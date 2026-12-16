#pragma once
#ifndef IOTM_RPC_KEY_PROOF
#define IOTM_RPC_KEY_PROOF 0
#endif
#if IOTM_RPC_KEY_PROOF == 1
#include "RpcLocalEnrollment.h"
#include "RpcKeyProof.h"
#if IOTM_RPC_LOCAL_ENROLLMENT == 1 || IOTM_RPC_STORAGE_FIXTURE == 1
#error "Proof cannot run in maintenance or fixture mode"
#endif
#if defined(ESP8266) && defined(esp8266_4mb)
#include <bearssl/bearssl.h>
#elif defined(ESP32) && defined(esp32_4mb)
#include <mbedtls/md.h>
#else
#error "Proof is restricted to the reviewed 4MB boards"
#endif
namespace iotm_rpc { namespace proof {
inline bool loadKey(uint8_t (&key)[32]) {
    wipe(key,sizeof(key));
    if (!enrollment::layoutOK()) return false;
    alignas(4) uint8_t record[StorageRecord::recordBytes] = {};
    bool read = false;
#if defined(ESP8266)
    read = ESP.flashRead(enrollment::sectorBase() + enrollment::recordOffset, record, sizeof(record));
#else
    nvs_handle_t h;
    if (nvs_open("iotm_rpc",NVS_READONLY,&h)==ESP_OK) {
        size_t n=sizeof(record);
        read = nvs_get_blob(h,"record_v1",record,&n)==ESP_OK && n==sizeof(record);
        nvs_close(h);
    }
#endif
    const bool ok=read && StorageRecord::inspect(record,sizeof(record))==StorageRecord::State::Valid;
    if (ok) memcpy(key,record+8,sizeof(key));
    wipe(record,sizeof(record));
    return ok;
}
inline bool nativeMac(const uint8_t* key,const uint8_t* msg,size_t n,uint8_t* out) {
#if defined(ESP8266)
    br_hmac_key_context kc;
    br_hmac_context hc;
    br_hmac_key_init(&kc,&br_sha256_vtable,key,32);
    br_hmac_init(&hc,&kc,32);
    br_hmac_update(&hc,msg,n);
    const bool ok=br_hmac_out(&hc,out)==32;
    wipe(&hc,sizeof(hc)); wipe(&kc,sizeof(kc));
    return ok;
#else
    const auto* md=mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
    return md && mbedtls_md_hmac(md,key,32,msg,n,out)==0;
#endif
}
inline bool answerStoredKey(const char* id,const uint8_t* request,size_t n,
                           uint8_t (&out)[packetBytes]) {
    wipe(out,sizeof(out));
    if (!request || n != packetBytes) return false;
    uint8_t key[32] = {};
    const bool ok=loadKey(key) && answer(nativeMac,key,id,request,n,out);
    wipe(key,sizeof(key));
    return ok;
}
} }
#endif
