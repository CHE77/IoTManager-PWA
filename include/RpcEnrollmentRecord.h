#pragma once
#include "RpcStorageRecord.h"
#include <string.h>

namespace iotm_rpc {
namespace enrollment {
inline void wipe(void* data, size_t size) {
    volatile uint8_t* p = static_cast<volatile uint8_t*>(data);
    while (size--) *p++ = 0;
}
inline int hexDigit(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}
// One complete local USB line, without CR/LF. No secret is echoed.
inline bool makeRecord(const char* line, size_t length, const char* id,
                       uint8_t (&out)[StorageRecord::recordBytes]) {
    wipe(out, sizeof(out));
    if (!line || !id) return false;
    const size_t idLen = strlen(id);
    if (idLen == 0 || idLen > 48 || length != 7 + idLen + 1 + 64 ||
        memcmp(line, "ENROLL ", 7) || memcmp(line + 7, id, idLen) ||
        line[7 + idLen] != ' ') return false;
    const uint8_t header[] = {'I','R','P','C',1,32,0,0};
    memcpy(out, header, sizeof(header));
    const char* hex = line + 8 + idLen;
    for (size_t i = 0; i < 32; ++i) {
        const int a = hexDigit(hex[2*i]), b = hexDigit(hex[2*i+1]);
        if (a < 0 || b < 0) { wipe(out, sizeof(out)); return false; }
        out[8+i] = static_cast<uint8_t>((a << 4) | b);
    }
    const uint32_t crc = StorageRecord::checksum(out, 40);
    for (unsigned i = 0; i < 4; ++i) out[40+i] = static_cast<uint8_t>(crc >> (8*i));
    if (StorageRecord::inspect(out, sizeof(out)) != StorageRecord::State::Valid) {
        wipe(out, sizeof(out)); return false;
    }
    return true;
}
} // namespace enrollment
} // namespace iotm_rpc
