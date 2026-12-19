#pragma once
#include "RpcSettingsChannel.h"
#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
#if defined(ESP8266)
#include <bearssl/bearssl.h>
#elif defined(ESP32)
#include <mbedtls/gcm.h>
#else
#error Unsupported settings channel target
#endif

namespace iotm_rpc { namespace settings_channel {
struct DeviceAead {
    static bool process(bool seal,const uint8_t* key,const uint8_t* iv,
                        const char* topic,size_t topicSize,const uint8_t* input,
                        size_t size,uint8_t* output) {
        bool ok = false;
#if defined(ESP8266)
        br_aes_ct_ctr_keys aes;
        br_gcm_context gcm;
        br_aes_ct_ctr_init(&aes,key,session_keys::keyBytes);
        br_gcm_init(&gcm,&aes.vtable,br_ghash_ctmul32);
        br_gcm_reset(&gcm,iv,12);
        br_gcm_aad_inject(&gcm,topic,topicSize);
        br_gcm_flip(&gcm);
        memcpy(output,input,size);
        br_gcm_run(&gcm,seal ? 1 : 0,output,size);
        if (seal) {
            br_gcm_get_tag(&gcm,output+size);
            ok = true;
        } else {
            ok = br_gcm_check_tag(&gcm,input+size) == 1;
        }
        session_keys::clear(&gcm,sizeof(gcm));
        session_keys::clear(&aes,sizeof(aes));
#elif defined(ESP32)
        mbedtls_gcm_context gcm;
        mbedtls_gcm_init(&gcm);
        const auto aad = reinterpret_cast<const uint8_t*>(topic);
        if (mbedtls_gcm_setkey(&gcm,MBEDTLS_CIPHER_ID_AES,key,256) == 0) {
            if (seal) {
                ok = mbedtls_gcm_crypt_and_tag(&gcm,MBEDTLS_GCM_ENCRYPT,size,iv,12,
                    aad,topicSize,input,output,tagBytes,output+size) == 0;
            } else {
                ok = mbedtls_gcm_auth_decrypt(&gcm,size,iv,12,aad,topicSize,
                    input+size,tagBytes,input,output) == 0;
            }
        }
        mbedtls_gcm_free(&gcm);
#endif
        if (!ok) session_keys::clear(output,size+(seal ? tagBytes : 0));
        return ok;
    }
};
} } // namespace iotm_rpc::settings_channel
#endif
