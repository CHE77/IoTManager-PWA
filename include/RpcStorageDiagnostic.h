#pragma once
#include <Arduino.h>
#include "RpcStorageLayout.h"
#include "RpcStorageFixture.h"
#ifndef IOTM_RPC_STORAGE_FIXTURE
#define IOTM_RPC_STORAGE_FIXTURE 0
#endif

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
// Only called after the exact layout check; never print storage bytes.
#if defined(ESP8266) && defined(esp8266_4mb)
inline const char* candidateSectorStatus(uint32_t fsEnd) {
    using namespace storage_fixture;
    const uint32_t base = fsEnd - 0x40200000u;
    auto read = [base](size_t offset, uint32_t* dest, size_t size) {
        const bool ok = ESP.flashRead(base + offset, dest, size);
        yield();
        return ok;
    };
#if IOTM_RPC_STORAGE_FIXTURE == 1
    // Diagnostic build only, local test boards. No erase; fixed public fixture.
    auto write = [base](const uint32_t* data, size_t size) {
        return ESP.flashWrite(base, data, size);
    };
    switch (runSector(read, write, true)) {
        case Result::Written: return "FIXTURE_WRITTEN_VERIFIED";
        case Result::Present: return "FIXTURE_PERSISTED";
        case Result::Refused: return "OCCUPIED_REFUSED";
        case Result::ReadError: return "READ_ERROR";
        case Result::WriteError: return "WRITE_ERROR";
        case Result::VerifyError: return "VERIFY_ERROR";
    }
#else
    switch (inspectSector(read)) {
        case State::Empty: return "EMPTY";
        case State::Present: return "FIXTURE_PRESENT";
        case State::Occupied: return "OCCUPIED";
        case State::ReadError: return "READ_ERROR";
    }
#endif
    return "UNAVAILABLE";
}
#elif defined(ESP32) && defined(esp32_4mb)
inline const char* candidateNamespaceStatus() {
    using namespace storage_fixture;
    nvs_handle_t handle;
    const esp_err_t rc = nvs_open("iotm_rpc", NVS_READONLY, &handle);
    if (rc == ESP_OK) {
        uint32_t buffer[bytes / 4] = {};
        size_t size = sizeof(buffer);
        const esp_err_t readRc = nvs_get_blob(handle, "fixture_v1", buffer, &size);
        nvs_close(handle);
        const bool exact = readRc == ESP_OK && matches(buffer, size);
        volatile uint32_t* wipe = buffer;
        for (size_t i = 0; i < bytes / 4; ++i) wipe[i] = 0;
        if (exact) {
#if IOTM_RPC_STORAGE_FIXTURE == 1
            return "FIXTURE_PERSISTED";
#else
            return "FIXTURE_PRESENT";
#endif
        }
        return "EXISTS_REFUSED";
    }
    if (rc != ESP_ERR_NVS_NOT_FOUND) return "UNAVAILABLE";
#if IOTM_RPC_STORAGE_FIXTURE == 1
    // Namespace did not exist. Never overwrite or erase existing NVS.
    if (nvs_open("iotm_rpc", NVS_READWRITE, &handle) != ESP_OK)
        return "OPEN_ERROR";
    const esp_err_t writeRc = nvs_set_blob(handle, "fixture_v1", words(), bytes);
    const esp_err_t commitRc = writeRc == ESP_OK ? nvs_commit(handle) : writeRc;
    nvs_close(handle);
    if (writeRc != ESP_OK || commitRc != ESP_OK) return "WRITE_ERROR";
    if (nvs_open("iotm_rpc", NVS_READONLY, &handle) != ESP_OK)
        return "VERIFY_ERROR";
    uint32_t buffer[bytes / 4] = {};
    size_t size = sizeof(buffer);
    const esp_err_t readRc = nvs_get_blob(handle, "fixture_v1", buffer, &size);
    nvs_close(handle);
    const bool exact = readRc == ESP_OK && matches(buffer, size);
    volatile uint32_t* wipe = buffer;
    for (size_t i = 0; i < bytes / 4; ++i) wipe[i] = 0;
    return exact ? "FIXTURE_WRITTEN_VERIFIED" : "VERIFY_ERROR";
#else
    return "ABSENT";
#endif
}
#endif
inline void printStorageLayoutDiagnostic() {
#if IOTM_RPC_STORAGE_FIXTURE == 1
    Serial.println("RPC storage: PUBLIC FIXTURE TEST BUILD");
#endif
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
    if (eligible) Serial.printf("RPC storage: candidate sector %s\n",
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
    if (eligible) Serial.printf("RPC storage: NVS namespace %s\n",
                                candidateNamespaceStatus());
#endif
}
} // namespace iotm_rpc
