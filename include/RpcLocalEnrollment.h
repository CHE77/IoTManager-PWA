#pragma once
#include "RpcStorageDiagnostic.h"
#include "RpcEnrollmentRecord.h"

#ifndef IOTM_RPC_LOCAL_ENROLLMENT
#define IOTM_RPC_LOCAL_ENROLLMENT 0
#endif
#if IOTM_RPC_LOCAL_ENROLLMENT == 1 && IOTM_RPC_STORAGE_FIXTURE == 1
#error "Enrollment and public fixture writer must not be enabled together"
#endif
#if IOTM_RPC_LOCAL_ENROLLMENT == 1 && !((defined(ESP8266) && defined(esp8266_4mb)) || (defined(ESP32) && defined(esp32_4mb)))
#error "Local enrollment is limited to the reviewed 4MB profiles"
#endif

namespace iotm_rpc {
namespace enrollment {
enum class KeyState { Absent, Valid, Invalid, Unavailable };
inline const char* statusName(KeyState state) {
    switch (state) {
        case KeyState::Absent: return "ABSENT";
        case KeyState::Valid: return "PRESENT_FORMAT_OK";
        case KeyState::Invalid: return "INVALID";
        default: return "UNAVAILABLE";
    }
}

#if defined(ESP8266) && defined(esp8266_4mb)
inline bool layoutOK() {
    return eligibleEsp8266Layout(ESP.getFlashChipSize(), ESP.getFlashChipRealSize(),
        reinterpret_cast<uintptr_t>(&_FS_start), reinterpret_cast<uintptr_t>(&_FS_end),
        reinterpret_cast<uintptr_t>(&_EEPROM_start));
}
inline uint32_t sectorBase() {
    return reinterpret_cast<uintptr_t>(&_FS_end) - 0x40200000u;
}
// Fixed aligned record slot, separate from the public fixture at offset zero.
constexpr uint32_t recordOffset = 64;
inline KeyState keyState() {
    if (!layoutOK()) return KeyState::Unavailable;
    alignas(4) uint8_t record[StorageRecord::recordBytes] = {};
    if (!ESP.flashRead(sectorBase() + recordOffset, record, sizeof(record))) {
        wipe(record, sizeof(record)); return KeyState::Unavailable;
    }
    const auto state = StorageRecord::inspect(record, sizeof(record));
    wipe(record, sizeof(record));
    return state == StorageRecord::State::Valid ? KeyState::Valid :
           state == StorageRecord::State::Empty ? KeyState::Absent : KeyState::Invalid;
}
#if IOTM_RPC_LOCAL_ENROLLMENT == 1
inline const char* store(const uint8_t (&record)[StorageRecord::recordBytes]) {
    if (!layoutOK() || keyState() != KeyState::Absent) return "REFUSED";
    const uint32_t base = sectorBase();
    auto reader = [base](size_t offset, uint32_t* dest, size_t size) {
        const bool ok = ESP.flashRead(base + offset, dest, size);
        yield();
        return ok;
    };
    const auto state = storage_fixture::inspectSector(reader);
    if (state != storage_fixture::State::Empty && state != storage_fixture::State::Present)
        return "REFUSED";
    // No erase and no overwrite. Only one fixed record in a verified blank slot.
    if (!ESP.flashWrite(base + recordOffset, record, sizeof(record))) return "WRITE_ERROR";
    alignas(4) uint8_t check[StorageRecord::recordBytes] = {};
    const bool ok = ESP.flashRead(base + recordOffset, check, sizeof(check)) &&
                    memcmp(record, check, sizeof(check)) == 0;
    wipe(check, sizeof(check));
    return ok ? "STORED_VERIFIED" : "VERIFY_ERROR";
}
#endif
#elif defined(ESP32) && defined(esp32_4mb)
inline bool layoutOK() {
    const esp_partition_t* p = esp_partition_find_first(
        ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_DATA_NVS, "nvs");
    return p && ESP.getFlashChipSize() == 0x400000u && eligibleEsp32Nvs(p->address,p->size);
}
inline KeyState keyState() {
    if (!layoutOK()) return KeyState::Unavailable;
    nvs_handle_t h;
    const esp_err_t opened = nvs_open("iotm_rpc", NVS_READONLY, &h);
    if (opened == ESP_ERR_NVS_NOT_FOUND) return KeyState::Absent;
    if (opened != ESP_OK) return KeyState::Unavailable;
    uint8_t record[StorageRecord::recordBytes] = {};
    size_t length = sizeof(record);
    const esp_err_t rc = nvs_get_blob(h, "record_v1", record, &length);
    nvs_close(h);
    const auto state = StorageRecord::inspect(record, length);
    wipe(record, sizeof(record));
    if (rc == ESP_ERR_NVS_NOT_FOUND) return KeyState::Absent;
    if (rc == ESP_ERR_NVS_INVALID_LENGTH || rc == ESP_ERR_NVS_TYPE_MISMATCH)
        return KeyState::Invalid;
    if (rc != ESP_OK) return KeyState::Unavailable;
    return state == StorageRecord::State::Valid ? KeyState::Valid : KeyState::Invalid;
}
#if IOTM_RPC_LOCAL_ENROLLMENT == 1
inline const char* store(const uint8_t (&record)[StorageRecord::recordBytes]) {
    if (!layoutOK() || keyState() != KeyState::Absent) return "REFUSED";
    // Only an absent namespace or our known public test fixture is accepted.
    const char* ns = candidateNamespaceStatus();
    if (strcmp(ns,"ABSENT") && strcmp(ns,"FIXTURE_PRESENT")) return "REFUSED";
    nvs_handle_t h;
    if (nvs_open("iotm_rpc", NVS_READWRITE, &h) != ESP_OK) return "OPEN_ERROR";
    size_t length = 0;
    const esp_err_t old = nvs_get_blob(h,"record_v1",nullptr,&length);
    if (old != ESP_ERR_NVS_NOT_FOUND) { nvs_close(h); return "REFUSED"; }
    const esp_err_t rc = nvs_set_blob(h,"record_v1",record,sizeof(record));
    const esp_err_t committed = rc == ESP_OK ? nvs_commit(h) : rc;
    nvs_close(h);
    if (rc != ESP_OK || committed != ESP_OK) return "WRITE_ERROR";
    if (nvs_open("iotm_rpc",NVS_READONLY,&h) != ESP_OK) return "VERIFY_ERROR";
    uint8_t check[StorageRecord::recordBytes] = {};
    length = sizeof(check);
    const esp_err_t read = nvs_get_blob(h,"record_v1",check,&length);
    nvs_close(h);
    const bool ok = read == ESP_OK && length == sizeof(check) &&
                    memcmp(record,check,sizeof(check)) == 0;
    wipe(check,sizeof(check));
    return ok ? "STORED_VERIFIED" : "VERIFY_ERROR";
}
#endif
#else
inline KeyState keyState() { return KeyState::Unavailable; }
#endif

inline void printKeyStatus() {
#if (defined(ESP8266) && defined(esp8266_4mb)) || (defined(ESP32) && defined(esp32_4mb))
    Serial.printf("RPC key: %s (remote RPC disabled)\n",statusName(keyState()));
#endif
}

#if IOTM_RPC_LOCAL_ENROLLMENT == 1
// Dedicated maintenance firmware only. One request per boot, no network services.
inline void localLoop(const char* id) {
    static char line[128] = {};
    static size_t used = 0;
    static bool finished = false, overflow = false;
    static unsigned long last = 0;
    if (finished) { delay(10); return; }
    const unsigned long now = millis();
    if (now - last >= 1000u) {
        last = now;
        Serial.printf("RPC ENROLL READY %s\n",id);
    }
    while (Serial.available()) {
        const int c = Serial.read();
        if (c < 0) break;
        if (c == '\n') {
            if (used && line[used-1] == '\r') --used;
            alignas(4) uint8_t record[StorageRecord::recordBytes] = {};
            const bool valid = !overflow && makeRecord(line,used,id,record);
            wipe(line,sizeof(line));
            const char* result = valid ? store(record) : "INVALID_REQUEST";
            wipe(record,sizeof(record));
            finished = true;
            Serial.printf("RPC ENROLL RESULT %s\n",result);
            break;
        }
        if (used < sizeof(line)) line[used++] = static_cast<char>(c);
        else overflow = true;
    }
    delay(1);
}
#endif
} // namespace enrollment
} // namespace iotm_rpc
