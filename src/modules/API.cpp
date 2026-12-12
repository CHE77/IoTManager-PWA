#include "ESPConfiguration.h"

void* getAPI_Cron(String subtype, String params);
void* getAPI_Loging(String subtype, String params);
void* getAPI_IoTMath(String subtype, String params);
void* getAPI_Ping(String subtype, String params);
void* getAPI_Runtime(String subtype, String params);
void* getAPI_Timer(String subtype, String params);
void* getAPI_UpdateServer(String subtype, String params);
void* getAPI_Variable(String subtype, String params);
void* getAPI_VButton(String subtype, String params);
void* getAPI_AnalogAdc(String subtype, String params);
void* getAPI_Bme280(String subtype, String params);
void* getAPI_Ds18b20(String subtype, String params);
void* getAPI_MQgas(String subtype, String params);
void* getAPI_SoftRTC(String subtype, String params);
void* getAPI_ButtonIn(String subtype, String params);
void* getAPI_ButtonOut(String subtype, String params);
// Not built for the ESP8266 targets (excluded via build_src_filter in platformio.ini)
#if defined(ESP32)
void* getAPI_Mcp23017(String subtype, String params);
void* getAPI_Multitouch(String subtype, String params);
void* getAPI_RadioPCM5102(String subtype, String params);
void* getAPI_Telegram_v2(String subtype, String params);
#endif
void* getAPI_TelegramLT(String subtype, String params);

void* getAPI(String subtype, String params) {
void* tmpAPI; void* foundAPI = nullptr;
if ((tmpAPI = getAPI_Cron(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_Loging(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_IoTMath(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_Ping(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_Runtime(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_Timer(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_UpdateServer(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_Variable(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_VButton(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_AnalogAdc(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_Bme280(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_Ds18b20(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_MQgas(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_SoftRTC(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_ButtonIn(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_ButtonOut(subtype, params)) != nullptr) foundAPI = tmpAPI;
// Not built for the ESP8266 targets (excluded via build_src_filter in platformio.ini)
#if defined(ESP32)
if ((tmpAPI = getAPI_Mcp23017(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_Multitouch(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_RadioPCM5102(subtype, params)) != nullptr) foundAPI = tmpAPI;
if ((tmpAPI = getAPI_Telegram_v2(subtype, params)) != nullptr) foundAPI = tmpAPI;
#endif
if ((tmpAPI = getAPI_TelegramLT(subtype, params)) != nullptr) foundAPI = tmpAPI;
return foundAPI;
}