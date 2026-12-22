#include "WsServer.h"
#include "classes/IoTScenario.h"
#include "MqttClient.h"
#include "RpcSettingsBackend.h"
#include "RpcLocalSavePolicy.h"
#include "LocalScenarioMode.h"
#if IOTM_LOCAL_SCENARIO_J4
#include "LocalScenarioWs.h"
#endif
#include <stdlib.h>
#include <string.h>
extern IoTScenario iotScen;

// авторизация веб-интерфейса, см. StandWebServer.cpp
extern String settingsFlashJson;
extern bool wsClientAuthenticated[WEBSOCKETS_CLIENT_MAX];
extern bool webAuthEnabled();
extern bool webCredsMatch(const String& user, const String& pass);
extern bool authTokenValid(const String& token);
#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 1
extern void getWebCreds(String& user,String& pass);
extern void invalidateWebAuthSessions();
#endif

#ifdef STANDARD_WEB_SOCKETS
// Remember only a parameter-free connection-page READ on the same socket.
// Never queue a settings write or carry a request across disconnects.
static bool pendingConnectionRead[WEBSOCKETS_CLIENT_MAX] = {};

void standWebSocketsInit() {
    standWebSocket.begin();
    standWebSocket.onEvent(webSocketEvent);
    SerialPrint("i", "WS", "WS server initialized");
    for (size_t i = 0; i < WEBSOCKETS_CLIENT_MAX; i++)
    {
        ws_clients[i] = -1;
        pendingConnectionRead[i] = false;
    }
}

// клиенту разрешены защищённые команды: пароль не задан, либо это соединение прошло /auth|
static bool wsClientAllowed(uint8_t num) {
    if (!webAuthEnabled()) return true;
    return num < WEBSOCKETS_CLIENT_MAX && wsClientAuthenticated[num];
}

// Call only after the same connection is authorized.
static void sendConnectionPage(uint8_t num) {
    if (!wsClientAllowed(num)) return;
    sendFileToWsByFrames("/widgets.json", "widget", "", num, WEB_SOCKETS_FRAME_SIZE);
    sendFileToWsByFrames("/config.json", "config", "", num, WEB_SOCKETS_FRAME_SIZE);
    sendStringToWs("settin", settingsFlashJson, num);
#ifdef WIFI_ASYNC                
    ssidListHeapJson = "{}";
    jsonWriteStr_(ssidListHeapJson, "0", "Scanning...");
#endif
    sendStringToWs("ssidli", ssidListHeapJson, num);
    sendStringToWs("errors", errorsHeapJson, num);
    // запуск асинхронного сканирования wifi сетей при переходе на страницу
    // соединений RouterFind(jsonReadStr(settingsFlashJson,
    // F("routerssid")));

}

void webSocketEvent(uint8_t num, WStype_t type, uint8_t* payload, size_t length) {
    switch (type) {
        case WStype_ERROR: {
            Serial.printf("[%u] Error!\n", num);
        } break;

        case WStype_DISCONNECTED: {
            Serial.printf("[%u] Disconnected!\n", num);
            // Clean up authentication state
            if (num < WEBSOCKETS_CLIENT_MAX) {
                wsClientAuthenticated[num] = false;
                pendingConnectionRead[num] = false;
            }
            standWebSocket.disconnect(num);
        } break;

        case WStype_CONNECTED: {
            SerialPrint("i", "WS " + String(num), "WS client connected");
            
            // 1. Сразу легализуем клиента для таски в main.cpp
            if (num < WEBSOCKETS_CLIENT_MAX) {
                ws_clients[num] = 1;
                wsClientAuthenticated[num] = false;
                pendingConnectionRead[num] = false;
            }
            
            // 2. Если клиентов слишком много, мягко кикаем ТОЛЬКО ЛИШНЕГО
            if (num >= 3) {
                SerialPrint("E", "WS", "Too many clients, connection closed!!!");
                jsonWriteInt(errorsHeapJson, "wse1", 1);
                
                // Сбрасываем только этот конкретный номер, не трогая остальных!
                standWebSocket.disconnect(num); 
                if (num < WEBSOCKETS_CLIENT_MAX) {
                    ws_clients[num] = -1;
                }
            }
        } break;

        case WStype_TEXT: {
            bool endOfHeaderFound = false;
            size_t maxAllowedHeaderSize = 15;  // максимальное количество символов заголовка
            size_t headerLenth = 0;
            String headerStr;
            for (size_t i = 0; i < length && i <= maxAllowedHeaderSize; i++) {
                headerLenth++;
                char s = (char)payload[i];
                headerStr += s;
                if (s == '|') {
                    endOfHeaderFound = true;
                    break;
                }
            }
            if (!endOfHeaderFound) {
                SerialPrint("E", "WS " + String(num), "Package without header");
                break;
            }

            //----------------------------------------------------------------------//
            // Страница веб интерфейса dashboard
            //----------------------------------------------------------------------//
            
            // Команды раздела "Управление" доступны без пароля, все остальные - только после входа
            bool openCmd = headerStr == "/pi|" || headerStr == "/tst|" || headerStr == "/|" ||
                           headerStr == "/params|" || headerStr == "/charts|" || headerStr == "/control|" ||
                           headerStr == "/devlist|" || headerStr == "/auth|";
            if (!openCmd && !wsClientAllowed(num)) {
                if (num < WEBSOCKETS_CLIENT_MAX && headerStr == "/connection|" &&
                    length == headerLenth) {
                    pendingConnectionRead[num] = true;
                    SerialPrint("i","WS " + String(num),"Connection page deferred until authentication");
                }
                standWebSocket.sendTXT(num, "/authreq|");
                SerialPrint("E", "WS " + String(num), "Access denied: " + headerStr);
                break;
            }

            if (headerStr == "/pi|") {
                standWebSocket.sendTXT(num, "/po|");
                Serial.printf("Ping client: %u\n", num);
                ws_clients[num]=1;
            }
            // публикация всех виджетов
            else if (headerStr == "/|") {
                sendFileToWsByFrames("/layout.json", "layout", "", num, WEB_SOCKETS_FRAME_SIZE);
            }

            else if (headerStr == "/params|") {
                // публикация всех статус сообщений при подключении svelte приложения без раздувания кучи
                char params[64];
                for (auto item : IoTItems) {
                    if (item->iAmLocal) {
                        if (item->getSubtype() != "Loging" && item->getSubtype() != "LogingDaily") {
                            snprintf(params, sizeof(params), "{\"%s\": \"%s\"}", item->getID().c_str(), item->getValue().c_str());
                            
                            // Создаем переменную String, чтобы она была левосторонним значением
                            String paramsStr = String(params);
                            sendStringToWs("params", paramsStr, num);
                        }
                    }
                }

                // генерация события подключения в модулях
                for (std::list<IoTItem*>::iterator it = IoTItems.begin(); it != IoTItems.end(); ++it) {
                    if ((*it)->iAmLocal) (*it)->onMqttWsAppConnectEvent();
                }
            }

            /*

            else if (headerStr == "/params|") {
                // публикация всех статус сообщений при подключении svelte приложения
                String params = "{}";
                for (std::list<IoTItem*>::iterator it = IoTItems.begin(); it != IoTItems.end(); ++it) {
                    if ((*it)->getSubtype() != "Loging") {
                        if ((*it)->getSubtype() != "LogingDaily") {
                            if ((*it)->iAmLocal) jsonWriteStr(params, (*it)->getID(), (*it)->getValue());
                        }
                    }
                }
                sendStringToWs("params", params, num);

                // генерация события подключения в модулях
                for (std::list<IoTItem*>::iterator it = IoTItems.begin(); it != IoTItems.end(); ++it) {
                    if ((*it)->iAmLocal) (*it)->onMqttWsAppConnectEvent();
                }
            }
            */

            // отвечаем на запрос графиков
            else if (headerStr == "/charts|") {
                // обращение к логированию из ядра
                // отправка данных графиков только в выбранный сокет
                for (std::list<IoTItem*>::iterator it = IoTItems.begin(); it != IoTItems.end(); ++it) {
                    // сбрасываем даты графиков
                    //  if ((*it)->getID().endsWith("-date")) {
                    //     (*it)->setTodayDate();
                    // }
                    if ((*it)->getSubtype() == "Loging" || (*it)->getSubtype() == "LogingDaily") {
                        (*it)->setPublishDestination(TO_WS, num);
                        (*it)->publishValue();
                    }
                }
            }

            //----------------------------------------------------------------------//
            // Страница веб интерфейса configutation
            //----------------------------------------------------------------------//

            // отвечаем данными на запрос страницы
#if IOTM_LOCAL_SCENARIO_J4
            else if (headerStr == "/scncheck|") {
                iotm_rpc::scenario::PreviewReply reply;
                if (num<WEBSOCKETS_CLIENT_MAX &&
                    iotm_rpc::scenario::localPreview(webAuthEnabled(),wsClientAuthenticated[num],
                        payload+headerLenth,length-headerLenth,reply))
                    standWebSocket.sendTXT(num,reply);
            }
#endif
            else if (headerStr == "/config|") {
#if IOTM_LOCAL_SCENARIO_J4
                if (num<WEBSOCKETS_CLIENT_MAX && wsClientAuthenticated[num] && webAuthEnabled() &&
                    iotm_rpc::scenario::previewAvailable())
                    standWebSocket.sendTXT(num,"/scncap|1");
#endif
                sendFileToWsByFrames("/items.json", "itemsj", "", num, WEB_SOCKETS_FRAME_SIZE);
                sendFileToWsByFrames("/widgets.json", "widget", "", num, WEB_SOCKETS_FRAME_SIZE);
                sendFileToWsByFrames("/config.json", "config", "", num, WEB_SOCKETS_FRAME_SIZE);
                sendFileToWsByFrames("/scenario.txt", "scenar", "", num, WEB_SOCKETS_FRAME_SIZE);
                sendStringToWs("settin", settingsFlashJson, num);
            }

            // обработка кнопки сохранить
#if IOTM_LOCAL_SCENARIO_J4
            // Refuse the complete legacy save sequence, including reload
            // and onStart. Layout is the middle frame of the same operation.
            else if (headerStr == "/gifnoc|" || headerStr == "/tuoyal|" || headerStr == "/oiranecs|") {
                Serial.println(F("Local scenario J4: legacy configuration save disabled"));
            }
#else
            else if (headerStr == "/gifnoc|") {
                writeFileUint8tByFrames("config.json", payload, length, headerLenth, 256);
            }
            else if (headerStr == "/tuoyal|") {
                writeFileUint8tByFrames("layout.json", payload, length, headerLenth, 256);
            }
            else if (headerStr == "/oiranecs|") {
                writeFileUint8tByFrames("scenario.txt", payload, length, headerLenth, 256);
                clearConfigure();
                globalVarsSync();   // в том числе подгружаем сохраненные значения элементов с флешки
                configure("/config.json");
                iotScen.loadScenario("/scenario.txt");
                // создаем событие завершения конфигурирования для возможности
                // выполнения блока кода при загрузке
                createItemFromNet("onStart", "1", 1);
            }
#endif

            //----------------------------------------------------------------------//
            // Страница веб интерфейса connection
            //----------------------------------------------------------------------//

            // отвечаем данными на запрос страницы
            else if (headerStr == "/connection|") {
                if (num < WEBSOCKETS_CLIENT_MAX) pendingConnectionRead[num] = false;
                sendConnectionPage(num);
            }

            // обработка кнопки сохранить settings.json
            else if (headerStr == "/sgnittes|") {
#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 1
                const bool authenticated = num < WEBSOCKETS_CLIENT_MAX && wsClientAuthenticated[num];
                if (!iotm_rpc::localSaveAuthenticated(webAuthEnabled(),authenticated)) {
                    Serial.println("Local settings transaction: NOT_COMMITTED (AUTH_REQUIRED)");
                    standWebSocket.sendTXT(num, "/authreq|");
                    break;
                }
                String oldUser, oldPass;
                getWebCreds(oldUser,oldPass);
                const char* reason = "UNSPECIFIED";
                const auto result = iotm_rpc::saveLocalSettingsTransaction(
                    payload + headerLenth,length - headerLenth,reason);
                if (result != iotm_rpc::SettingsCommit::Committed) {
                    const char* status = result == iotm_rpc::SettingsCommit::Unknown ?
                        "OUTCOME_UNKNOWN" : "NOT_COMMITTED";
                    Serial.printf("Local settings transaction: %s (%s)\n",status,reason);
                    jsonWriteStr_(errorsHeapJson,"rpcSave",status);
                    jsonWriteStr_(errorsHeapJson,"rpcSaveReason",reason);
                    sendStringToWs("errors",errorsHeapJson,num);
                    break;
                }
                Serial.println("Local settings transaction: COMMITTED_VERIFIED");
                jsonWriteStr_(errorsHeapJson,"rpcSave","COMMITTED_VERIFIED");
                jsonWriteStr_(errorsHeapJson,"rpcSaveReason","COMMITTED_VERIFIED");
                // A password change must revoke sessions and tokens issued under the old credentials.
                if (!webCredsMatch(oldUser,oldPass)) {
                    invalidateWebAuthSessions();
                    Serial.println("Web credentials changed; login required again");
                }
#else
                writeUint8tToString(payload, length, headerLenth, settingsFlashJson);
                writeFileUint8tByFrames("settings.json", payload, length, headerLenth, 256);
#endif
                sendStringToWs("errors", errorsHeapJson, num);
                // если не было создано приема данных по udp - то создадим его
                addThisDeviceToList();
#ifdef WIFI_ASYNC                
#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 0
                settingsFlashJson = readFile(F("settings.json"), 4096);
                settingsFlashJson.replace("\r\n", "");
#endif
                // Never log settingsFlashJson: it contains credentials.
                WiFiUtilsItit();
#endif
                // Notify only about active local metadata, not a durable-write ACK.
                mqttRequestDeviceInfoRefresh();
            }

            // обработка кнопки сохранить настройки mqtt
            else if (headerStr == "/mqtt|") {
                sendStringToWs("settin", settingsFlashJson,
                               num);         // отправляем в ответ новые полученные настройки
                handleMqttStatus(false, 8);  // меняем статус на неопределенный
                mqttReconnect();             // начинаем переподключение
                sendStringToWs("errors", errorsHeapJson,
                               num);  // отправляем что статус неопределен
                sendStringToWs("ssidli", ssidListHeapJson, num);
            }

            // запуск асинхронного сканирования wifi сетей при нажатии выпадающего
            // списка
            else if (headerStr == "/scan|") {
#ifndef WIFI_ASYNC
                std::vector<String> jArray;
                jsonReadArray(settingsFlashJson, "routerssid", jArray);
                RouterFind(jArray);
                sendStringToWs("ssidli", ssidListHeapJson, num);
#else
                //String ssidScan = "{Scaning...}";
                //ssidListHeapJson = "{}";
                //jsonWriteStr_(ssidListHeapJson, "0", "Scanning...");
                //Serial.println("Async scan:" + String(ssidListHeapJson));
                sendStringToWs("ssidli", ssidListHeapJson, num);
                if (ssidListHeapJson == "{\"0\":\"Scanning...\"}")
                    ScanAsync();
#endif

            }

            //----------------------------------------------------------------------//
            // Страница веб интерфейса list
            //----------------------------------------------------------------------//

            // отвечаем данными на запрос страницы list
            else if (headerStr == "/list|") {
                sendStringToWs("settin", settingsFlashJson, num);
                // отправим список устройств в зависимости от того что выбрал user
                // sendDeviceList(num);
            }

            // отвечаем на запрос списка устройств (это отдельный запрос который
            // делает приложение при подключении)
            else if (headerStr == "/devlist|") {
                // отправим список устройств в зависимости от того что выбрал user
                sendDeviceList(num);
            }

            // сохраняем данные листа
            else if (headerStr == "/tsil|") {
                writeFileUint8tByFrames("devlist.json", payload, length, headerLenth, 256);
            }

            //----------------------------------------------------------------------//
            // Страница веб интерфейса system
            //----------------------------------------------------------------------//

            // отвечаем данными на запрос страницы
            else if (headerStr == "/system|") {
                sendStringToWs("errors", errorsHeapJson, num);
                sendStringToWs("settin", settingsFlashJson, num);
            }

            else if (headerStr == "/localt|") {
                String timeStr = String((char*)payload + 8);
                //Serial.println("Время с фронта: /localt|" + timeStr);
            
                // Обрезаем дробную часть, если есть
                int dotIndex = timeStr.indexOf('.');
                if (dotIndex != -1) {
                    timeStr = timeStr.substring(0, dotIndex);
                }
            
                // Парсим UNIX-время в секундах
                time_t unixTime = (time_t)timeStr.toInt();
            
                // Создаём структуру timeval
                timeval tv;
                tv.tv_sec = unixTime;  // Секунды эпохи
                tv.tv_usec = 0;        // Микросекунды
            
                // Устанавливаем время
                if (settimeofday(&tv, NULL) == 0) {
                    //Serial.printf("Время установлено: %ld\n", unixTime);
                    #ifdef LIBRETINY
                    SerialPrint("i", F("Time"), "Время установлено из браузера: ");     
                    #else 
                    SerialPrint("i", F("Time"), "Время установлено из браузера: " + String(unixTime));  
                    #endif          
                } else {
                    #ifdef LIBRETINY
                    //Serial.printf("Ошибка установки времени: %ld\n", unixTime);
                    SerialPrint("i", F("=>WS"), "Ошибка установки времени: ");
                    #else
                    SerialPrint("i", F("=>WS"), "Ошибка установки времени: " + String(unixTime));
                    #endif
                }
                // timeval tv2{0, 0};
                // timezone tz = timezone{0, 0};
                // time_t epoch = 0;
                // if (gettimeofday(&tv2, &tz) != -1) {
                //     epoch = tv2.tv_sec;
                // }
                // unixTime = epoch;
                // SerialPrint("I", F("NTP"), "TIME " + String(unixTime));
            }

            //----------------------------------------------------------------------//
            // Страница веб интерфейса dev
            //----------------------------------------------------------------------//
            else if (headerStr == "/dev|") {
                sendStringToWs("errors", errorsHeapJson, num);
                sendStringToWs("settin", settingsFlashJson, num);
                sendFileToWsByFrames("/config.json", "config", "", num, WEB_SOCKETS_FRAME_SIZE);
                sendFileToWsByFrames("/items.json", "itemsj", "", num, WEB_SOCKETS_FRAME_SIZE);
                // sendFileToWsByFrames("/layout.json", "layout", "", num,
                // WEB_SOCKETS_FRAME_SIZE);
            }

            //----------------------------------------------------------------------//
            // Страница веб интерфейса update
            //----------------------------------------------------------------------//
            else if (headerStr == "/profile|") {
                // для версии 451 отдаем myProfile.json
                sendFileToWsByFrames("/ota.json", "otaupd", "", num, WEB_SOCKETS_FRAME_SIZE);
                if (FileFS.exists("/myProfile.json")) {
                    sendFileToWsByFrames("/myProfile.json", "prfile", "", num, WEB_SOCKETS_FRAME_SIZE);
                    // для версии 452 и более отдаем flashProfile.json
                } else if (FileFS.exists("/flashProfile.json")) {
                    sendFileToWsByFrames("/flashProfile.json", "prfile", "", num, WEB_SOCKETS_FRAME_SIZE);
                }
            }

            //----------------------------------------------------------------------//
            // отдельные команды веб интерфейса
            //----------------------------------------------------------------------//

            // переписать любое поле в errors json
            else if (headerStr == "/rorre|") {
                writeUint8tValueToJsonString(payload, length, headerLenth, errorsHeapJson);
            }

            // команда перезагрузки esp
            else if (headerStr == "/reboot|") {
                ESP.restart();
            }

            // команда очистки всех логов esp
            else if (headerStr == "/clean|") {
                cleanLogs();
            }

            // команда обновления прошивки esp
            else if (headerStr == "/update|") {
                String path;
                writeUint8tToString(payload, length, headerLenth, path);
                upgrade_firmware(3, path);
            }

            // Прием команд control c dashboard
            else if (headerStr == "/control|") {
                String msg;
                writeUint8tToString(payload, length, headerLenth, msg);
                String key = selectFromMarkerToMarker(msg, "/", 0);
                String value = selectFromMarkerToMarker(msg, "/", 1);
                generateOrder(key, value);
                SerialPrint("i", F("=>WS"), "Msg from svelte web, WS No: " + String(num) + ", msg: " + msg);
            }

            else if (headerStr == "/tst|") {
                standWebSocket.sendTXT(num, "/tstr|");
            }

            // получаем команду посланную из модуля
            else if (headerStr == "/order|") {
                String json;
                writeUint8tToString(payload, length, headerLenth, json);

                String id, key, value;
                jsonRead(json, "id", id);
                jsonRead(json, "key", key);
                jsonRead(json, "value", value);

                SerialPrint("i", F("=>WS"), "Msg from module, id: " + id);

                for (std::list<IoTItem*>::iterator it = IoTItems.begin(); it != IoTItems.end(); ++it) {
                    if ((*it)->getID() == id) {
                        (*it)->onModuleOrder(key, value);
                    }
                }
            }
            
            // Вход для WebSocket соединения: /auth|токен (токен выдаёт HTTP /login) или /auth|логин:пароль
            else if (headerStr == "/auth|") {
                String credentials;
                writeUint8tToString(payload, length, headerLenth, credentials);
                bool ok = false;
                int colonIndex = credentials.indexOf(':');
                if (colonIndex != -1) {
                    ok = webCredsMatch(credentials.substring(0, colonIndex), credentials.substring(colonIndex + 1));
                } else {
                    ok = authTokenValid(credentials);
                }
                if (ok && num < WEBSOCKETS_CLIENT_MAX) {
                    wsClientAuthenticated[num] = true;
                    standWebSocket.sendTXT(num, "/authok|");
                    SerialPrint("i", "WS " + String(num), "WebSocket client authenticated");
                    if (pendingConnectionRead[num]) {
                        pendingConnectionRead[num] = false;
                        SerialPrint("i","WS " + String(num),"Restoring authenticated connection page");
                        sendConnectionPage(num);
                    }
                } else {
                    if (num < WEBSOCKETS_CLIENT_MAX) {
                        wsClientAuthenticated[num] = false;
                        pendingConnectionRead[num] = false;
                    }
                    standWebSocket.sendTXT(num, "/authfail|");
                    SerialPrint("E", "WS " + String(num), "WebSocket authentication failed");
                }
            }

        } break;

        case WStype_BIN: {
            Serial.printf("[%u] get binary length: %u\n", num, length);
            // hexdump(payload, length);
            // standWebSocket.sendBIN(num, payload, length);
        } break;

        case WStype_FRAGMENT_TEXT_START: {
            Serial.printf("[%u] fragment test start: %u\n", num, length);
        } break;

        case WStype_FRAGMENT_BIN_START: {
            Serial.printf("[%u] fragment bin start: %u\n", num, length);
        } break;

        case WStype_FRAGMENT: {
            Serial.printf("[%u] fragment: %u\n", num, length);
        } break;

        case WStype_FRAGMENT_FIN: {
            Serial.printf("[%u] fragment finish: %u\n", num, length);
        } break;

        case WStype_PING: {
            Serial.printf("[%u] ping: %u\n", num, length);
        } break;

        case WStype_PONG: {
            Serial.printf("[%u] pong: %u\n", num, length);
        } break;

        default: {
            Serial.printf("[%u] not recognized: %u\n", num, length);
        } break;
    }
}

// публикация статус сообщений в ws (недостаток в том что делаем бродкаст всем
// клиентам поднятым в свелте!!!)
void publishStatusWs(const String& topic, const String& data) {
    String path = mqttRootDevice + "/" + topic;
    String json = "{}";
    jsonWriteStr(json, "status", data);
    jsonWriteStr(json, "topic", path);
    sendStringToWs("status", json, -1);
}

// публикация дополнительных json сообщений в ws
void publishJsonWs(const String& topic, String& json) {
    String path = mqttRootDevice + "/" + topic;
    jsonWriteStr(json, "topic", path);
    // TO DO отправка полей в веб
    // sendStringToWs("status", json, -1);
}

// данные которые мы отправляем в сокеты переодически
void periodicWsSend() {
    sendStringToWs("ssidli", ssidListHeapJson, -1);
    sendStringToWs("errors", errorsHeapJson, -1);
    // отправляем переодичестки только в авто режиме
    if (jsonReadInt(settingsFlashJson, F("udps")) != 0) {
        sendStringToWs("devlis", devListHeapJson, -1);
    }
}

#ifdef ESP32
void hexdump(const void* mem, uint32_t len, uint8_t cols = 16) {
    const uint8_t* src = (const uint8_t*)mem;
    Serial.printf("\n[HEXDUMP] Address: 0x%08X len: 0x%X (%d)", (ptrdiff_t)src, len, len);
    for (uint32_t i = 0; i < len; i++) {
        if (i % cols == 0) {
            Serial.printf("\n[0x%08X] 0x%08X: ", (ptrdiff_t)src, i);
        }
        Serial.printf("%02X ", *src);
        src++;
    }
    Serial.printf("\n");
}
#endif
#endif

void sendFileToWsByFrames(const String& filename, const String& header, const String& json, int client_id, size_t frameSize) {
    if (header.length() != 6) {
        SerialPrint("E", "FS", F("wrong header size"));
        return;
    }

    auto path = filepath(filename);
    auto file = FileFS.open(path, "r");
    //SerialPrint("I", "sendFileToWsByFrames", ("reed file: ")+ path);
    if (!file) {
        SerialPrint("E", "FS", F("reed file error"));
        return;
    }

    size_t totalSize = file.size();
    // Serial.println("Send file '" + String(filename) + "', file size: " +
    // String(totalSize));

    char buf[32];
    sprintf(buf, "%04d", json.length() + 12);
    String data = header + "|" + String(buf) + "|" + json;

    size_t headerSize = data.length();
    auto frameBuf = new uint8_t[frameSize];
    size_t maxPayloadSize = frameSize - headerSize;
    uint8_t* payloadBuf = nullptr;

    int i = 0;
    while (file.available()) {
        if (i == 0) {
            data.toCharArray((char*)frameBuf, frameSize);
            payloadBuf = &frameBuf[headerSize];
        } else {
            maxPayloadSize = frameSize;
            headerSize = 0;
            payloadBuf = &frameBuf[0];
        }

        size_t payloadSize = file.read(payloadBuf, maxPayloadSize);
        if (payloadSize) {
            size_t size = headerSize + payloadSize;

            bool fin = false;
            if (size == frameSize) {
                fin = false;
            } else {
                fin = true;
            }

            bool continuation = false;
            if (i == 0) {
                continuation = false;
            } else {
                continuation = true;
            }

//             Serial.println(String(i) + ") " + "ws: " + String(client_id) + " fr sz: " 
//             + String(size) + " fin: " + String(fin) + " cnt: " +
//             String(continuation));
#ifdef ASYNC_WEB_SOCKETS
            if (client_id == -1) {
                //ws.broadcastBIN(frameBuf, size, fin, continuation);
                ws.binaryAll(frameBuf, size);
            } else {
                //ws.sendBIN(client_id, frameBuf, size, fin, continuation);
                ws.binary(client_id,frameBuf, size);
            }
#elif defined (STANDARD_WEB_SOCKETS)
            if (client_id == -1) {
                standWebSocket.broadcastBIN(frameBuf, size, fin, continuation);

            } else {
                standWebSocket.sendBIN(client_id, frameBuf, size, fin, continuation);
            }
#endif
        }
        i++;
    }
    payloadBuf = &frameBuf[0];
    delete[] payloadBuf;
    file.close();
}

void sendStringToWs(const String& header, String& payload, int client_id) {
#ifdef LIBRETINY    
    if (/* (!getNumAPClients() && !isNetworkActive())  || */ !getNumWSClients()) {
#else
    if ( (!getNumAPClients() && !isNetworkActive())  ||  !getNumWSClients()) {
#endif        
      //  SerialPrint("E", "sendStringToWs", "getNumAPClients: " + String(getNumAPClients()) + "isNetworkActive: " + String(isNetworkActive() + "getNumWSClients: " + String(getNumWSClients())));
        // standWebSocket.disconnect(); // это и ниже надо сделать при -
        // standWebSocket.close();      // - отключении AP И WiFi(STA), надо менять ядро WiFi. Сейчас не закрывается сессия клиента при пропаже AP И WiFi(STA)
        return;
    }

    if (header.length() != 6) {
        SerialPrint("E", "FS", F("wrong header size"));
        return;
    }

    // Same binary framing, without a variable-size stack buffer or extra NUL write.
    const size_t totalSize = 12u + payload.length();
    auto* dataArray = static_cast<uint8_t*>(malloc(totalSize));
    if (!dataArray) return;
    memcpy(dataArray,header.c_str(),6);
    memcpy(dataArray+6,"|0012|",6);
    memcpy(dataArray+12,payload.c_str(),payload.length());
#ifdef ASYNC_WEB_SOCKETS
    if (client_id == -1) {
        ws.binaryAll((uint8_t*)dataArray, totalSize);
    } else {
        ws.binary(client_id, (uint8_t*)dataArray, totalSize);
    }
#elif defined (STANDARD_WEB_SOCKETS)
    if (client_id == -1) {
        standWebSocket.broadcastBIN((uint8_t*)dataArray, totalSize);
    } else {
        standWebSocket.sendBIN(client_id, (uint8_t*)dataArray, totalSize);
    }
#endif
    free(dataArray);
}

void disconnectWSClient(uint8_t client_id)
{
    standWebSocket.disconnect(client_id);
    Serial.printf("[WS] Client %u -disconnected\n", client_id);
}

void sendDeviceList(uint8_t num)
{
    if (jsonReadInt(settingsFlashJson, F("udps")) != 0) {
        // если включен автопоиск то отдаем список из оперативной памяти
        SerialPrint("i", "FS", "heap list");
        sendStringToWs("devlis", devListHeapJson, num);
    } else {
        // если выключен автопоиск то отдаем список из флешь памяти
        String updated;
        if (getManualDeviceListForWeb(updated)) {
            sendStringToWs("devlis",updated,num);
        } else {
            sendFileToWsByFrames("/devlist.json", "devlis", "", num, WEB_SOCKETS_FRAME_SIZE);
        }
        SerialPrint("i", "FS", "flash list");
    }
}
#ifdef ASYNC_WEB_SOCKETS
int getNumWSClients() { return ws.count(); }
#elif defined (STANDARD_WEB_SOCKETS)
int getNumWSClients() { return standWebSocket.connectedClients(false); }
#endif