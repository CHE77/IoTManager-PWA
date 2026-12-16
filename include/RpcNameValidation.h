#pragma once
#include <stddef.h>
#include <stdint.h>

namespace iotm_rpc {
// MQTT and settings names are limited to 96 UTF-8 bytes. Reject malformed
// UTF-8, ASCII/C1 controls, NUL and all-ASCII-space names.
inline bool validDeviceName(const char* s, size_t n) {
    if (!s || !n || n > 96 || s[0] == ' ' || s[n-1] == ' ') return false;
    const auto* p = reinterpret_cast<const uint8_t*>(s);
    for (size_t i=0; i<n;) {
        uint32_t cp = p[i++];
        unsigned extra = 0;
        uint32_t min = 0;
        if (cp >= 0xc2 && cp <= 0xdf) { cp &= 0x1f; extra=1; min=0x80; }
        else if (cp >= 0xe0 && cp <= 0xef) { cp &= 0x0f; extra=2; min=0x800; }
        else if (cp >= 0xf0 && cp <= 0xf4) { cp &= 0x07; extra=3; min=0x10000; }
        else if (cp >= 0x80) return false;
        if (extra > n-i) return false;
        while (extra--) {
            if ((p[i] & 0xc0) != 0x80) return false;
            cp = (cp << 6) | (p[i++] & 0x3f);
        }
        if (cp < min || cp < 0x20 || (cp >= 0x7f && cp <= 0x9f) ||
            (cp >= 0xd800 && cp <= 0xdfff) || cp > 0x10ffff ||
            (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069)) return false;
    }
    return true;
}
// Reserve the exact device RPC subtree even while the RPC service is disabled.
inline bool isReservedRpcTopic(const char* root, const char* topic) {
    if (!root || !*root || !topic) return false;
    while (*root) if (*root++ != *topic++) return false;
    const char suffix[] = "/rpc/v1";
    for (size_t i=0; i<sizeof(suffix)-1; ++i) if (topic[i] != suffix[i]) return false;
    return topic[sizeof(suffix)-1] == '/' || topic[sizeof(suffix)-1] == '\0';
}
} // namespace iotm_rpc
