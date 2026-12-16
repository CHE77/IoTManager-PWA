#pragma once
#include <Arduino.h>
#include "RpcStorageLayout.h"

#if defined(ESP8266) && defined(esp8266_4mb)
extern "C" {
extern uint32_t _FS_start;
extern uint32_t _FS_end;
extern uint32_t _EEPROM_start;
}
#elif defined(ESP32) && defined(esp32_4mb)
#include <esp_partition.h>
#include <nvs.h>
#endif

namespace iotm_rpc {
// Only called for the exact approved geometry. Never display raw bytes.
#if defined(ESP8266) && defined(esp8266_4mb)
inline const char* candidateSectorStatus(uint32_t fsEnd) {
    uint32_t words[16];
    const uint32_t offset = fsEnd - 0x40200000u;
    const char* status = "EMPTY";
    for (uint32_t i = 0; i < 4096u; i += sizeof(words)) {
        if (!ESP.flashRead(offset + i, words, sizeof(words))) {
            status = "READ_ERROR";
            break;
        }
        bool blank = true;
        for (uint32_t word : words) if (word != 0xffffffffu) blank = false;
        if (!blank) {
            status = "OCCUPIED";
            break;
        }
        yield();
    }
    volatile uint32_t* wipe = words;
    for (size_t i = 0; i < sizeof(words)/sizeof(words[0]); ++i) wipe[i] = 0;
    return status;
}
#elif defined(ESP32) && defined(esp32_4mb)
inline const char* candidateNamespaceStatus() {
    nvs_handle_t handle;
    const esp_err_t rc = nvs_open("iotm_rpc", NVS_READONLY, &handle);
    if (rc == ESP_ERR_NVS_NOT_FOUND) return "ABSENT";
    if (rc != ESP_OK) return "UNAVAILABLE";
    nvs_close(handle);
    // Existing namespace must not be assumed to be ours.
    return "EXISTS";
}
#endif
inline void printStorageLayoutDiagnostic() {
#if defined(ESP8266) && defined(esp8266_4mb)
    const uint32_t fsStart = reinterpret_cast<uintptr_t>(&_FS_start);
    const uint32_t fsEnd = reinterpret_cast<uintptr_t>(&_FS_end);
    const uint32_t eepromStart = reinterpret_cast<uintptr_t>(&_EEPROM_start);
    const uint32_t configured = ESP.getFlashChipSize();
    const uint32_t physical = ESP.getFlashChipRealSize();
    Serial.printf("RPC storage: flash configured/physical %lu/%lu bytes\n",
                  (unsigned long)configured, (unsigned long)physical);
    Serial.printf("RPC storage: FS %08lX-%08lX EEPROM %08lX\n",
                  (unsigned long)fsStart, (unsigned long)fsEnd, (unsigned long)eepromStart);
    const bool eligible = eligibleEsp8266Layout(configured, physical, fsStart, fsEnd, eepromStart);
    Serial.printf("RPC storage: ESP8266 layout %s (read-only diagnostic)\n",
                  eligible ? "MATCH" : "UNSUPPORTED");
    if (eligible) Serial.printf("RPC storage: candidate sector %s (read-only)\n",
                                candidateSectorStatus(fsEnd));
#elif defined(ESP32) && defined(esp32_4mb)
    const esp_partition_t* p = esp_partition_find_first(
        ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_DATA_NVS, "nvs");
    if (p) {
        Serial.printf("RPC storage: NVS offset %08lX size %lu bytes\n",
                      (unsigned long)p->address, (unsigned long)p->size);
    }
    const bool eligible = p && ESP.getFlashChipSize() == 0x400000u &&
                          eligibleEsp32Nvs(p->address, p->size);
    Serial.printf("RPC storage: ESP32 layout %s (read-only diagnostic)\n",
                  eligible ? "MATCH" : "UNSUPPORTED");
    if (eligible) Serial.printf("RPC storage: NVS namespace %s (read-only)\n",
                                candidateNamespaceStatus());
#endif
}
} // namespace iotm_rpc
