#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>

namespace iotm_rpc { namespace session_keys {
constexpr size_t keyBytes = 32;
struct Keys {
    uint8_t clientToDevice[keyBytes] = {};
    uint8_t deviceToClient[keyBytes] = {};
};
inline void clear(void* p, size_t n) {
    volatile uint8_t* v = static_cast<volatile uint8_t*>(p);
    while (n--) *v++ = 0;
}
inline bool nonzero(const uint8_t* p) {
    uint8_t value = 0;
    for (size_t i=0;i<keyBytes;++i) value |= p[i];
    return value != 0;
}
// RFC 5869 HKDF-SHA256, exactly one 32-byte expansion block per direction.
// Only for an independently authenticated, fresh transcript. This helper
// does not authenticate a peer, generate nonces, or establish a session.
// Mac contract: bool(key32, message, length, output32).
// Input buffers must not overlap the output Keys object.
template<class Mac>
bool derive(Mac mac, const uint8_t* master, const uint8_t* transcriptHash, Keys& out) {
    clear(&out,sizeof(out));
    if (!master || !transcriptHash || !nonzero(master) || !nonzero(transcriptHash)) return false;
    uint8_t prk[keyBytes] = {};
    // The terminal byte is RFC 5869 block counter 1, not a NUL terminator.
    static const char c2d[] = "IoTM RPC v1 session c2d AES-256-GCM\x01";
    static const char d2c[] = "IoTM RPC v1 session d2c AES-256-GCM\x01";
    const bool ok = mac(transcriptHash,master,keyBytes,prk) &&
        mac(prk,reinterpret_cast<const uint8_t*>(c2d),sizeof(c2d)-1,out.clientToDevice) &&
        mac(prk,reinterpret_cast<const uint8_t*>(d2c),sizeof(d2c)-1,out.deviceToClient);
    clear(prk,sizeof(prk));
    if (!ok) clear(&out,sizeof(out));
    return ok;
}
} }
