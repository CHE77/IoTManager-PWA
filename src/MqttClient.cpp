#include "MqttClient.h"
#include "MqttExtendedVersion.h"
#include "RpcNameValidation.h"
#include "RpcDeviceInfoRefresh.h"
#include "RpcKeyProofEmbedded.h"
#include "classes/IoTDiscovery.h"
#include <cstring>
#if IOTM_MQTT_TLS == 1
#include "RpcMqttTlsPolicy.h"
#include "MqttTlsCaLocal.h"
#include <time.h>

// A plausible clock is only a prerequisite for X.509 validity checking.
// It does not authenticate the time source. Never disable verification.
static bool prepareMqttTls() {
    const time_t now = time(nullptr);
    if (!iotm_rpc::mqttTlsConfigAllowed(mqttServer.c_str(),mqttPort,
            IOTM_MQTT_TLS_HOST,IOTM_MQTT_TLS_PORT,
            mqttUser.length()>0 && mqttPass.length()>0,
            now >= 1704067200)) {
        SerialPrint("E",F("MQTT"),F("TLS configuration or clock not ready"));
        return false;
    }
    if (!strstr(IOTM_MQTT_CA_PEM,"-----BEGIN CERTIFICATE-----")) {
        SerialPrint("E",F("MQTT"),F("TLS CA missing"));
        return false;
    }
#if defined(ESP8266)
    static BearSSL::X509List anchors(IOTM_MQTT_CA_PEM);
    if (!anchors.getCount()) {
        SerialPrint("E",F("MQTT"),F("TLS CA invalid"));
        return false;
    }
    espClient.setTrustAnchors(&anchors);
    espClient.setX509Time(now);
#elif defined(ESP32)
    espClient.setCACert(IOTM_MQTT_CA_PEM);
    espClient.setHandshakeTimeout(10);
#endif
    return true;
}
#endif

// MQTT Extended 0.15.0: metadata only. Do not expose the settings document.
static char lastPublishedDeviceName[97] = {};
static iotm_rpc::DeviceInfoRefresh deviceInfoRefresh;

void mqttRequestDeviceInfoRefresh() { deviceInfoRefresh.request(); }
#if IOTM_RPC_KEY_PROOF == 1
static bool proofSubscribed = false;
static bool proofAttempted = false;
static uint32_t proofLastAttempt = 0;
static const char proofRequestSuffix[] = "/rpc/v1/proof/request";
static const char proofResponseSuffix[] = "/rpc/v1/proof/response";
static String proofTopic(const char* suffix) {
    String topic;
    const size_t n = mqttRootDevice.length() + strlen(suffix);
    if (mqttRootDevice.isEmpty() || mqttRootDevice.length() > 96 ||
        mqttRootDevice.indexOf('+') >= 0 || mqttRootDevice.indexOf('#') >= 0 ||
        !topic.reserve(n+1)) return topic;
    topic = mqttRootDevice;
    topic += suffix;
    if (topic.length() != n) topic = "";
    return topic;
}
static void handleKeyProof(const char* topic, const uint8_t* data, size_t n) {
    using namespace iotm_rpc::proof;
    if (!proofSubscribed || !mqtt.connected() || n != packetBytes) return;
    const String request = proofTopic(proofRequestSuffix);
    if (request.isEmpty() || strcmp(topic,request.c_str())) return;
    const uint32_t now = millis();
    if (proofAttempted && uint32_t(now-proofLastAttempt) < 1000u) return;
    proofAttempted = true;
    proofLastAttempt = now;
    uint8_t response[packetBytes] = {};
    if (answerStoredKey(chipId.c_str(),data,n,response)) {
        const String dest=proofTopic(proofResponseSuffix);
        if (!dest.isEmpty()) mqtt.publish(dest.c_str(),response,sizeof(response),false);
    }
    wipe(response,sizeof(response));
}
#endif
static bool publishDeviceInfo(bool force = true) {
    if (!mqtt.connected() || mqttRootDevice.isEmpty()) return false;

    // Filter the settings read so unrelated keys and values do not fill RAM.
    StaticJsonDocument<64> filter;
    filter["name"] = true;
    StaticJsonDocument<256> selected;
    const auto err = deserializeJson(selected, settingsFlashJson,
                                     DeserializationOption::Filter(filter));
    if (err) {
        SerialPrint("E", F("MQTT"), F("Extended info: name read failed"));
        return false;
    }
    const char* deviceName = selected["name"] | "";
    // Keep the new protocol bounded on low-memory targets.
    if (strlen(deviceName) > 96 || chipId.length() > 48) {
        SerialPrint("E", F("MQTT"), F("Extended info: field too long"));
        return false;
    }
    if (!deviceName[0]) deviceName = chipId.c_str();
    if (!force && strcmp(lastPublishedDeviceName, deviceName) == 0) return true;

#if defined(ESP8266)
    const char* platform = "ESP8266";
#elif defined(ESP32)
    const char* platform = "ESP32";
#elif defined(LIBRETINY)
    const char* platform = "LibreTiny";
#else
    const char* platform = "unknown";
#endif

#if IOTM_RPC_KEY_PROOF == 1
    StaticJsonDocument<352> info;
#else
    StaticJsonDocument<320> info;
#endif
    info["id"] = chipId.c_str();
    info["name"] = deviceName;
    info["platform"] = platform;
    info["firmware"] = FIRMWARE_VERSION;
    info["build"] = FIRMWARE_NAME;
    info["protocol"] = 1;
    info["extendedVersion"] = MQTT_EXTENDED_VERSION;
    info["gitRevision"] = IOTM_GIT_REVISION;
    JsonArray capabilities = info.createNestedArray("capabilities");
    capabilities.add("info");
    capabilities.add("heartbeat");
    capabilities.add("rpc-disabled");
#if IOTM_RPC_KEY_PROOF == 1
    if (proofSubscribed) capabilities.add("rpc-key-proof");
#endif
    if (info.overflowed()) return false;

    // Bounded serialization; JSON escaping is performed by ArduinoJson.
    char payload[512];
    const size_t expected = measureJson(info);
    if (expected >= sizeof(payload)) return false;
    const size_t written = serializeJson(info, payload, sizeof(payload));
    if (written != expected) return false;

    const String topic = mqttRootDevice + "/info";
    // Stream the payload without increasing PubSubClient's global buffer.
    if (!mqtt.beginPublish(topic.c_str(), written, true)) return false;
    if (mqtt.write(reinterpret_cast<const uint8_t*>(payload), written) != written) {
        // A partial MQTT packet must not be followed by another packet.
        espClient.stop();
        return false;
    }
    const bool ok = mqtt.endPublish();
    if (ok) {
        memcpy(lastPublishedDeviceName, deviceName, strlen(deviceName) + 1);
        deviceInfoRefresh.published();
    }
    return ok;
}

// MQTT Extended 0.15.1: non-retained presence signal.
static constexpr uint32_t HEARTBEAT_INTERVAL_MS = 15000;
static uint32_t heartbeatLastMs = 0;
static uint32_t heartbeatSeq = 0;
static uint32_t heartbeatSession = 0;
static uint32_t heartbeatConnectionCount = 0;

static void publishHeartbeat() {
    heartbeatLastMs = millis();
    if (!mqtt.connected() || mqttRootDevice.isEmpty()) return;
    StaticJsonDocument<192> doc;
    doc["session"] = heartbeatSession;
    doc["seq"] = ++heartbeatSeq;
    doc["uptime"] = heartbeatLastMs / 1000UL;
#if defined(ESP8266) || defined(ESP32)
    doc["heap"] = ESP.getFreeHeap();
#endif
    char payload[160];
    const size_t expected = measureJson(doc);
    if (doc.overflowed() || expected >= sizeof(payload)) return;
    const size_t n = serializeJson(doc, payload, sizeof(payload));
    if (n != expected) return;
    const String topic = mqttRootDevice + "/heartbeat";
    if (!mqtt.beginPublish(topic.c_str(), n, false)) return;
    if (mqtt.write(reinterpret_cast<const uint8_t*>(payload), n) != n) {
        espClient.stop();
        return;
    }
    mqtt.endPublish();
}

static void startHeartbeatSession() {
    // Non-security discriminator; never use as an RPC nonce.
    const uint32_t previous = heartbeatSession;
    heartbeatSession = static_cast<uint32_t>(random(1L, 2147483647L))
                     ^ micros() ^ ++heartbeatConnectionCount;
    if (!heartbeatSession || heartbeatSession == previous) {
        heartbeatSession = previous + 1U;
        if (!heartbeatSession) heartbeatSession = 1U;
    }
    heartbeatSeq = 0;
    publishHeartbeat();
}

void mqttInit() {
    mqtt.setCallback(mqttCallback);
    ts.add(
        WIFI_MQTT_CONNECTION_CHECK, MQTT_RECONNECT_INTERVAL,
        [&](void*) {
            if (isNetworkActive()) {
                SerialPrint("i", F("WIFI"), "http://" + jsonReadStr(settingsFlashJson, F("ip")));
                wifiUptimeCalc();
                if (mqtt.connected()) {
                    SerialPrint("i", F("MQTT"), "OK");
                    mqttUptimeCalc();
                    handleMqttStatus(false);

                    // setLedStatus(LED_OFF);
                } else {
                    SerialPrint("E", F("MQTT"), F("✖ Connection lost"));
                    handleMqttStatus(false);
                    mqttUptime = 0;
                    mqttConnect();
                }
            } else {
                SerialPrint("E", F("WIFI"), F("✖ Lost WiFi connection"));
                ts.remove(WIFI_MQTT_CONNECTION_CHECK);
                wifiUptime = 0;
                startAPMode();
            }
        },
        nullptr, true);
}

void mqttLoop() {
    if (!isNetworkActive() || !mqtt.connected()) {
        return;
    }
    mqtt.loop();
    const uint32_t now = millis();
    if (mqtt.connected() && deviceInfoRefresh.due(now)) {
        deviceInfoRefresh.complete(now,publishDeviceInfo(false));
    }
    if (mqtt.connected() && static_cast<uint32_t>(millis() - heartbeatLastMs) >= HEARTBEAT_INTERVAL_MS) {
        publishHeartbeat();
        // Refresh metadata only if the active local settings name changed.
        if (mqtt.connected()) publishDeviceInfo(false);
    }
}

boolean mqttConnect() {
    getMqttData();
    bool res = false;
    if (mqttServer == "") {
        SerialPrint("E", "MQTT", F("mqttServer empty"));

        handleMqttStatus(true, 6);

        return res;
    }
    SerialPrint("i", "MQTT", "connection started");

    SerialPrint("i", "MQTT", "broker " + mqttServer + ":" + String(mqttPort, DEC));
    SerialPrint("i", "MQTT", "topic " + mqttRootDevice);

    // setLedStatus(LED_FAST);

#if IOTM_MQTT_TLS == 1
    if (!mqtt.connected() && !prepareMqttTls()) return false;
#endif
    mqtt.setServer(mqttServer.c_str(), mqttPort);

    if (!mqtt.connected()) {
        bool connected = false;
        if (mqttUser != "" && mqttPass != "") {
            if (HOMEdDiscovery)
            {
                connected = mqtt.connect(chipId.c_str(), mqttUser.c_str(), mqttPass.c_str(), (HOMEdDiscovery->HOMEdTopic + "/device/custom/" + nameId).c_str(), 1, true, "{\"status\":\"offline\"}");
            }
            else
            {
                connected = mqtt.connect(chipId.c_str(), mqttUser.c_str(), mqttPass.c_str(), (mqttRootDevice + "/state").c_str(), 1, true, "{\"status\":\"offline\"}");
            }
            SerialPrint("i", F("MQTT"), F("Go to connection with login and password"));
        } else if (mqttUser == "" && mqttPass == "") {
            if (HOMEdDiscovery)
            {
                connected = mqtt.connect(chipId.c_str(), (HOMEdDiscovery->HOMEdTopic + "/device/custom/" + nameId).c_str(), 1, true, "{\"status\":\"offline\"}");
            }
            else
            {
                connected = mqtt.connect(chipId.c_str(), (mqttRootDevice + "/state").c_str(), 1, true, "{\"status\":\"offline\"}");
            }
            SerialPrint("i", F("MQTT"), F("Go to connection without login and password"));
        } else {
            SerialPrint("E", F("MQTT"), F("✖ Login or password missed"));
            handleMqttStatus(true, 7);
            return res;
        }

        if (mqtt.state() == 0) {
            SerialPrint("i", F("MQTT"), F("✔ connected"));
            handleMqttStatus(true);
            //   setLedStatus(LED_OFF);
            mqttSubscribe();
            publishDeviceInfo();
            if (mqtt.connected()) startHeartbeatSession();
            res = mqtt.connected();
        } else {
            SerialPrint("E", F("MQTT"), "🡆 Could't connect, retry in " + String(MQTT_RECONNECT_INTERVAL / 1000) + "s");
            handleMqttStatus(true);
            //  setLedStatus(LED_FAST);
        }
    }
    return res;
}

void mqttDisconnect() {
    SerialPrint("i", F("MQTT"), F("disconnected"));
    mqtt.disconnect();
}

void mqttReconnect() {
    mqttDisconnect();
    mqttConnect();
}

bool mqttIsConnect(){
    return mqtt.connected();
}

void getMqttData() {
    mqttServer = jsonReadStr(settingsFlashJson, F("mqttServer"));
    mqttPort = jsonReadInt(settingsFlashJson, F("mqttPort"));
    mqttUser = jsonReadStr(settingsFlashJson, F("mqttUser"));
    mqttPass = jsonReadStr(settingsFlashJson, F("mqttPass"));
    mqttPrefix = jsonReadStr(settingsFlashJson, F("mqttPrefix"));
    if (jsonReadInt(settingsFlashJson, F("HOMEd_names"))){
    nameId = jsonReadStr(settingsFlashJson, F("name"));}
    else{nameId = getChipId();}
    mqttRootDevice = mqttPrefix + "/" + chipId;
}

void mqttSubscribe() {
    SerialPrint("i", F("MQTT"), F("subscribed"));
    SerialPrint("i", F("MQTT"), mqttRootDevice);
    mqtt.subscribe(mqttPrefix.c_str());
    mqtt.subscribe((mqttRootDevice + "/+/control").c_str());
    mqtt.subscribe((mqttRootDevice + "/update").c_str());
#if IOTM_RPC_KEY_PROOF == 1
    proofSubscribed = false;
    const String request = proofTopic(proofRequestSuffix);
    if (!request.isEmpty() &&
        iotm_rpc::enrollment::keyState() == iotm_rpc::enrollment::KeyState::Valid) {
        proofSubscribed = mqtt.subscribe(request.c_str(),0);
    }
#endif

    if (jsonReadBool(settingsFlashJson, "mqttin")) {
        mqtt.subscribe((mqttPrefix + "/+/+/event/#").c_str());
        mqtt.subscribe((mqttPrefix + "/+/+/order/#").c_str());
        mqtt.subscribe((mqttPrefix + "/+/+/info").c_str());
    }
    for (std::list<IoTItem*>::iterator it = IoTItems.begin(); it != IoTItems.end(); ++it) {
        if ((*it)->getSubtype() == "ExternalMQTT") {
            String tmps = (*it)->getMqttExterSub();
            if (tmps != ""){
                mqtt.subscribe(tmps.c_str());
                SerialPrint("i", F("MQTT"), ("subscribed external " + tmps).c_str());
            }
        }
    }
    if(HOMEdDiscovery)
        HOMEdDiscovery->mqttSubscribeDiscovery();
    if(HADiscovery)
        HADiscovery->mqttSubscribeDiscovery();
        // оттправляем все статусы
    if(HOMEdDiscovery || HADiscovery)
    {
        for (std::list<IoTItem *>::iterator it = IoTItems.begin(); it != IoTItems.end(); ++it)
        {
            if ((*it)->iAmLocal)
            {
                publishStatusMqtt((*it)->getID(), (*it)->getValue());
                (*it)->onMqttWsAppConnectEvent();
            }
        }
    }
}

void mqttSubscribeExternal(String topic, bool usePrefix) {

    // SerialPrint("i", F("MQTT"), mqttRootDevice);
    String _sb_topic = topic;
    if (usePrefix)
    {
        _sb_topic = mqttPrefix + "/" + topic;
    }
    mqtt.subscribe(_sb_topic.c_str());

    SerialPrint("i", F("MQTT"), ("subscribed external " + _sb_topic).c_str());
}

void mqttCallback(char* topic, uint8_t* payload, size_t length) {
    // No RPC command may fall through to legacy module, HELLO or control handlers.
    if (iotm_rpc::isReservedRpcTopic(mqttRootDevice.c_str(), topic)) {
#if IOTM_RPC_KEY_PROOF == 1
        handleKeyProof(topic,payload,length);
#endif
        return;
    }
    String topicStr = String(topic);
    // SerialPrint("i", "=>MQTT", topicStr);
    String payloadStr;
    payloadStr.reserve(length + 1);
    for (size_t i = 0; i < length; i++) {
        payloadStr += (char)payload[i];
    }

    // генерация события прихода mqtt сообщения в модуле
    for (std::list<IoTItem*>::iterator it = IoTItems.begin(); it != IoTItems.end(); ++it) {
        (*it)->onMqttRecive(topicStr, payloadStr);
    }

    if (payloadStr.startsWith("HELLO")) {
        SerialPrint("i", F("MQTT"), F("Full update"));
        publishDeviceInfo();

        // публикация всех виджетов
        publishWidgets();

        // публикация всех статус сообщений при подключении приложения и генерация события подключения приложения в модулях
        for (std::list<IoTItem*>::iterator it = IoTItems.begin(); it != IoTItems.end(); ++it) {
            if ((*it)->iAmLocal) {
                publishStatusMqtt((*it)->getID(), (*it)->getValue());
                (*it)->onMqttWsAppConnectEvent();
            }
        }

        // отправка данных графиков - данный код будет оптимизирован после завершения написания приложения с новыми графиками
        for (std::list<IoTItem*>::iterator it = IoTItems.begin(); it != IoTItems.end(); ++it) {
            String subtype = (*it)->getSubtype();
            if (subtype == "Loging" || subtype == "LogingDaily" || subtype == "LogingHourly" || subtype == "SDLoging" || subtype == "Lognew2") {
                (*it)->setPublishDestination(TO_MQTT);
                (*it)->publishValue();
            }
        }

#ifdef GATE_MODE
        publishTimes();
#endif
#ifdef EnableLogging
        choose_log_date_and_send();
#endif
    }

    else if (topicStr.indexOf(F("control")) != -1) {
        String key = selectFromMarkerToMarker(topicStr, "/", 3);

        String valueIfJson = "";  // проверяем формат, если json то берем статус, иначе - как есть
        if (!jsonRead(payloadStr, F("status"), valueIfJson, false))
            generateOrder(key, payloadStr);
        else
            generateOrder(key, valueIfJson);

        SerialPrint("i", F("=>MQTT"), "Msg from iotmanager app: " + key + " " + payloadStr);
    }

    // здесь мы получаем события с других устройств, которые потом проверяются в сценариях этого устройства
    else if (topicStr.indexOf("event") != -1) {
        if (!jsonReadBool(settingsFlashJson, "mqttin")) {
            return;
        }
        if (topicStr.indexOf(chipId) == -1) {
            String devId = selectFromMarkerToMarker(topicStr, "/", 2);
            String id = selectFromMarkerToMarker(topicStr, "/", 3);
            analyzeMsgFromNet(payloadStr, id);
            // SerialPrint("i", F("=>MQTT"), "Received event from other device: '" + devId + "' " + id + " " + valAsStr);
        }
    }

    // здесь мы получаем прямые команды которые сразу выполнятся на этом устройстве
    // необходимо для тех кто хочет управлять своим устройством из mqtt
    else if (topicStr.indexOf("order") != -1) {
        if (!jsonReadBool(settingsFlashJson, "mqttin")) {
            return;
        }
        String devId = selectFromMarkerToMarker(topicStr, "/", 2);
        String id = selectFromMarkerToMarker(topicStr, "/", 3);
        generateOrder(id, payloadStr);
        SerialPrint("i", F("=>MQTT"), "Received direct order " + id + " " + payloadStr);
    }
}

boolean publish(const String& topic, const String& data) {
    if (mqtt.beginPublish(topic.c_str(), data.length(), false)) {
        mqtt.print(data);
        return mqtt.endPublish();
    }
    return false;
}

boolean publishData(const String& topic, const String& data) {
    String path = mqttRootDevice + "/" + topic;
    if (!publish(path, data)) {
        SerialPrint("E", F("MQTT"), F("on publish data"));
        return false;
    }
    return true;
}

boolean publishChartMqtt(const String& topic, const String& data) {
    String path = mqttRootDevice + "/" + topic + "/status";
    if (!publish(path, data)) {
        SerialPrint("E", F("MQTT"), F("on publish chart"));
        return false;
    }
    return true;
}

boolean publishStatusMqtt(const String& topic, const String& data) {
    if (HOMEdDiscovery)
    {
        HOMEdDiscovery->publishStatusHOMEd(topic, data);
    }
    String path = mqttRootDevice + "/" + topic + "/status";
    String json = "{}";
    jsonWriteStr(json, "status", data);
    return mqtt.publish(path.c_str(), json.c_str(), false);
}

boolean publishJsonMqtt(const String& topic, const String& json) {
    String path = mqttRootDevice + "/" + topic + "/status";
    return mqtt.publish(path.c_str(), json.c_str(), false);
}

boolean publishEvent(const String& topic, const String& data) {
    String path = mqttRootDevice + "/" + topic + "/event";
    return mqtt.publish(path.c_str(), data.c_str(), false);
}

void publishWidgets() {
    /*
    auto file = seekFile("layout.json");
    if (!file) {
        SerialPrint("E", F("MQTT"), F("no file layout.json"));
        return;
    }
    size_t size = file.size();
    DynamicJsonDocument doc(size * 2);
    DeserializationError error = deserializeJson(doc, file);
    */
   auto file = seekFile("layout.json");
    if (!file) {
        SerialPrint("E", F("MQTT"), F("no file layout.json"));
        return;
    }
    size_t size = file.size();
    SpiJsonDocument doc(size * 2);
    DeserializationError error = deserializeJson(doc, file);
    if (error) {
        SerialPrint("E", F("MQTT"), error.f_str());
        jsonWriteInt(errorsHeapJson, F("jse3"), 1);  // Ошибка чтения json файла с виджетами при отправки в mqtt
    }
    JsonArray arr = doc.as<JsonArray>();
    for (JsonVariant value : arr) {
        publishData("config", value.as<String>());
    }
    file.close();
}

// ------------------ MQTT & Chart Functions ------------------

#ifdef SD_ENABLE
  #include <SdFat.h>
  extern SdFat sd;
#endif
bool publishChartFileToMqtt(String path, String id, int maxCount, String seriesArray, String typeChart) {
    String oneSingleJson = "";
    bool fileReadSuccess = false;

#ifdef SD_ENABLE
    // Чтение с SD-карты
    if (path.startsWith("/lg/")) {
        FsFile configFile = sd.open(path.c_str(), O_RDONLY);
        if (configFile) {
            oneSingleJson.reserve(configFile.fileSize());
            while (configFile.available()) {
                oneSingleJson += (char)configFile.read();
            }
            configFile.close();
            fileReadSuccess = true;
        } else {
            SerialPrint("E", F("SDLoging"), path + " file reading error (SD), json not created, return");
            return false;
        }
    }
#endif

    // Чтение из LittleFS / SPIFFS
    if (!fileReadSuccess) {
        File configFile = FileFS.open(path, FILE_READ);
        if (!configFile) {
            SerialPrint("E", F("Loging"), path + " file reading error (FS), json not created, return");
            return false;
        }
        oneSingleJson = configFile.readString();
        configFile.close();
    }

    if (oneSingleJson.length() == 0) {
        SerialPrint("E", F("Loging"), path + " file is empty");
        return false;
    }

    // Убираем лишнюю запятую в конце, если она осталась после записи точек
    if (oneSingleJson.endsWith(",")) {
        oneSingleJson.remove(oneSingleJson.length() - 1);
    }

    // Формируем топик статуса
    String topic = mqttRootDevice + "/" + id + "/status";

    // Проверяем тип графика: если передали пустую строку, по умолчанию ставим "line"
    String chartTypeVal = (typeChart.length() > 0) ? typeChart : "line";

    // Собираем итоговый JSON
    String json = "{";
    json += "\"maxCount\":" + String(maxCount) + ",";
    json += "\"topic\":\"" + topic + "\",";
    json += "\"typeChart\":\"" + chartTypeVal + "\",";
    if (seriesArray.length() > 0) {
        json += "\"series\":" + seriesArray + ",";
    }
    json += "\"status\":[" + oneSingleJson + "]";
    json += "}";

    json.replace("},]}", "}]}");

    SerialPrint("i", F("Loging"), "Custom chart (" + chartTypeVal + ") json size: " + String(json.length()));
    
    // Передаем в штатный отправщик
    publishChartMqtt(id, json);

    return true;
}
/*
bool publishChartFileToMqtt(String path, String id, int maxCount) {
    String oneSingleJson = "";
    bool fileReadSuccess = false;

#ifdef SD_ENABLE
    // Если поддержка SD включена в сборку и путь ведет на SD
    if (path.startsWith("/lg/")) {
        FsFile configFile = sd.open(path.c_str(), O_RDONLY);
        if (configFile) {
            oneSingleJson.reserve(configFile.fileSize());
            while (configFile.available()) {
                oneSingleJson += (char)configFile.read();
            }
            configFile.close();
            fileReadSuccess = true;
        } else {
            SerialPrint("E", F("SDLoging"), path + " file reading error (SD), json not created, return");
            return false;
        }
    }
#endif

    // Если SD не используется или путь относится к LittleFS/SPIFFS
    if (!fileReadSuccess) {
        File configFile = FileFS.open(path, FILE_READ);
        if (!configFile) {
            SerialPrint("E", F("Loging"), path + " file reading error (FS), json not created, return");
            return false;
        }
        oneSingleJson = configFile.readString();
        configFile.close();
    }

    if (oneSingleJson.length() == 0) {
        SerialPrint("E", F("Loging"), path + " file is empty");
        return false;
    }

    String topic = mqttRootDevice + "/" + id;
    oneSingleJson = "{\"maxCount\":" + String(maxCount) + ",\"topic\":\"" + topic + "\",\"status\":[" + oneSingleJson + "]}";
    
    oneSingleJson.replace("},]}", "}]}");

    SerialPrint("i", F("Loging"), "json size: " + String(oneSingleJson.length()));
    publishChartMqtt(id, oneSingleJson);

    return true;
}
*/
void handleMqttStatus(bool send, int state) {
    if (state == -1) {
            state = mqtt.state();
    }
    String stateStr = getStateStr(state);
    // Serial.println(stateStr);
    jsonWriteStr_(errorsHeapJson, F("mqtt"), stateStr);
    if (!send) sendStringToWs("errors", errorsHeapJson, -1);
}

const String getStateStr(int e) {
    switch (e) {
        case -4:  // Нет ответа от сервера
        return F("e1");
        break;
        case -3:  // Соединение было разорвано
        return F("e2");
        break;
        case -2:  // Ошибка соединения. Обычно возникает когда неверно указано название сервера MQTT
        return F("e3");
        break;
        case -1:  // Клиент был отключен
        return F("e4");
        break;
        case 0:  // подключено
        return F("e5");
        break;
        case 1:  // Ошибка версии
        return F("e6");
        break;
        case 2:  // Отклонен идентификатор
        return F("e7");
        break;
        case 3:  // Не могу установить соединение
        return F("e8");
        break;
        case 4:  // Неправильное имя пользователя/пароль
        return F("e9");
        break;
        case 5:  // Не авторизован для подключения
        return F("e10");
        break;
        case 6:  // Название сервера пустое
        return F("e11");
        break;
        case 7:  // Имя пользователя или пароль пустые
        return F("e12");
        break;
        case 8:  // Подключение в процессе
        return F("e13");
        break;
    default:
        return F("unk");
        break;
    }
}

void mqttUptimeCalc() {
    static unsigned int prevMillis;
    mqttUptime = mqttUptime + (millis() - prevMillis);
    prevMillis = millis();
}

void wifiUptimeCalc() {
    static unsigned int prevMillis;
    wifiUptime = wifiUptime + (millis() - prevMillis);
    prevMillis = millis();
}
