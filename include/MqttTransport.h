#pragma once
#ifndef IOTM_MQTT_TLS
#define IOTM_MQTT_TLS 0
#endif
#if IOTM_MQTT_TLS != 0 && IOTM_MQTT_TLS != 1
#error "IOTM_MQTT_TLS must be 0 or 1"
#endif

// Included by Global.h after the platform WiFi headers.
#if IOTM_MQTT_TLS == 1
#if defined(ESP8266) && defined(esp8266_4mb)
#include <WiFiClientSecureBearSSL.h>
using MqttTransport = BearSSL::WiFiClientSecure;
#elif defined(ESP32) && defined(esp32_4mb)
#include <WiFiClientSecure.h>
using MqttTransport = WiFiClientSecure;
#else
#error "TLS opt-in is limited to reviewed ESP8266/ESP32 4MB profiles"
#endif
#else
using MqttTransport = WiFiClient;
#endif
