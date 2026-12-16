#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>

namespace iotm_rpc { namespace proof {
constexpr size_t nonceBytes = 32;
constexpr size_t tagBytes = 32;
constexpr size_t packetBytes = nonceBytes + tagBytes;
inline void wipe(void* p, size_t n) {
    volatile uint8_t* v = static_cast<volatile uint8_t*>(p);
    while (n--) *v++ = 0;
}
inline bool equalTag(const uint8_t* a, const uint8_t* b) {
    uint8_t difference = 0;
    for (size_t i=0; i<tagBytes; ++i) difference |= a[i] ^ b[i];
    return difference == 0;
}
// Purpose-separated HMAC for a read-only proof. This is NOT a session or encryption.
// MAC contract: bool(key32, message, length, output32).
template<class Mac>
bool tag(Mac mac, bool response, const uint8_t* key, const char* id,
         const uint8_t* nonce, uint8_t* out) {
    if (!key || !id || !nonce || !out) return false;
    const size_t idLen = strlen(id);
    if (!idLen || idLen > 48) return false;
    const char* label = response ? "IoTM RPC v1 proof response readonly" : "IoTM RPC v1 proof request";
    const size_t labelLen = strlen(label)+1;
    uint8_t message[128] = {};
    memcpy(message,label,labelLen);
    message[labelLen] = static_cast<uint8_t>(idLen);
    memcpy(message+labelLen+1,id,idLen);
    memcpy(message+labelLen+1+idLen,nonce,nonceBytes);
    return mac(key,message,labelLen+1+idLen+nonceBytes,out);
}
template<class Mac>
bool answer(Mac mac, const uint8_t* key, const char* id,
            const uint8_t* request, size_t n, uint8_t (&out)[packetBytes]) {
    wipe(out,sizeof(out));
    if (!request || n != packetBytes) return false;
    uint8_t expected[tagBytes] = {};
    const bool ok = tag(mac,false,key,id,request,expected) && equalTag(expected,request+nonceBytes);
    wipe(expected,sizeof(expected));
    if (!ok) return false;
    memcpy(out,request,nonceBytes);
    if (tag(mac,true,key,id,out,out+nonceBytes)) return true;
    wipe(out,sizeof(out));
    return false;
}
} }
