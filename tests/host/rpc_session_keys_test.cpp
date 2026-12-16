#include "RpcSessionKeys.h"
#include <openssl/hmac.h>
#include <openssl/evp.h>
#include <cassert>
#include <cstdio>
#include <cstring>
using namespace iotm_rpc::session_keys;
static bool mac(const uint8_t* key,const uint8_t* msg,size_t n,uint8_t* out) {
    unsigned len=0;
    return HMAC(EVP_sha256(),key,32,msg,n,out,&len) && len==32;
}
static void hex(const char* s,uint8_t* out,size_t n) {
    for(size_t i=0;i<n;++i){unsigned v=0;assert(std::sscanf(s+2*i,"%2x",&v)==1);out[i]=static_cast<uint8_t>(v);}
}
int main(){
    uint8_t master[32], transcript[32], expected[32], zero[32]={};
    for(unsigned i=0;i<32;++i){master[i]=i;transcript[i]=32+i;}
    Keys k, alternate;
    assert(derive(mac,master,transcript,k));
    hex("39ba9b1e0079bd9ce9f40d1c6f530042e4461f8fc25333160d30ffd3ce14d639",expected,32);assert(memcmp(expected,k.clientToDevice,32)==0);
    hex("1ced4e3e416f060dabf7420e06fd428ec6efb0dfd4d0d10aec5a1c8443d44e64",expected,32);assert(memcmp(expected,k.deviceToClient,32)==0);
    assert(memcmp(k.clientToDevice,k.deviceToClient,32)!=0);
    transcript[0]^=1;assert(derive(mac,master,transcript,alternate));
    assert(memcmp(k.clientToDevice,alternate.clientToDevice,32)!=0);
    assert(memcmp(k.deviceToClient,alternate.deviceToClient,32)!=0);transcript[0]^=1;
    assert(!derive(mac,master,zero,alternate));assert(!nonzero(alternate.clientToDevice)&&!nonzero(alternate.deviceToClient));
    assert(!derive(mac,zero,transcript,alternate));assert(!derive(mac,nullptr,transcript,alternate));
    unsigned calls=0;
    auto fails=[&](const uint8_t* key,const uint8_t* msg,size_t n,uint8_t* out){
        return ++calls<3 && mac(key,msg,n,out);
    };
    assert(!derive(fails,master,transcript,alternate));
    assert(!nonzero(alternate.clientToDevice)&&!nonzero(alternate.deviceToClient));
    // Offline public AES-GCM interoperability fixture, not a wire format.
    const uint8_t iv[12]={0,1,2,3,4,5,6,7,8,9,10,11};
    const uint8_t aad[]="IoTM public fixture";
    const uint8_t plain[]="read-only fixture";
    constexpr size_t n=sizeof(plain)-1;
    uint8_t cipher[n+16]={}, recovered[n+16]={}, reference[n+16]={};
    hex("9aa09915f419f7c0e62314380cf817e03bbd67aea24e85c8844c99d61a39a50656",reference,sizeof(reference));
    EVP_CIPHER_CTX* ctx=EVP_CIPHER_CTX_new();assert(ctx);
    int len=0,total=0;
    assert(EVP_EncryptInit_ex(ctx,EVP_aes_256_gcm(),nullptr,k.clientToDevice,iv)==1);
    assert(EVP_EncryptUpdate(ctx,nullptr,&len,aad,sizeof(aad)-1)==1);
    assert(EVP_EncryptUpdate(ctx,cipher,&len,plain,n)==1);total=len;
    assert(EVP_EncryptFinal_ex(ctx,cipher+total,&len)==1);total+=len;
    assert(total==int(n));assert(EVP_CIPHER_CTX_ctrl(ctx,EVP_CTRL_GCM_GET_TAG,16,cipher+n)==1);
    assert(memcmp(cipher,reference,sizeof(reference))==0);
    EVP_CIPHER_CTX_free(ctx);
    auto decrypt=[&](const uint8_t* key,const uint8_t* input){
        auto* d=EVP_CIPHER_CTX_new();assert(d);
        int l=0,w=0;
        const bool ok=EVP_DecryptInit_ex(d,EVP_aes_256_gcm(),nullptr,key,iv)==1 &&
            EVP_DecryptUpdate(d,nullptr,&l,aad,sizeof(aad)-1)==1 &&
            EVP_DecryptUpdate(d,recovered,&w,input,n)==1 &&
            EVP_CIPHER_CTX_ctrl(d,EVP_CTRL_GCM_SET_TAG,16,const_cast<uint8_t*>(input+n))==1 &&
            EVP_DecryptFinal_ex(d,recovered+w,&l)==1;
        EVP_CIPHER_CTX_free(d);
        if(!ok)clear(recovered,sizeof(recovered));
        return ok;
    };
    assert(decrypt(k.clientToDevice,cipher));assert(memcmp(recovered,plain,n)==0);
    assert(!decrypt(k.deviceToClient,cipher));
    cipher[n]^=1;assert(!decrypt(k.clientToDevice,cipher));
    clear(&k,sizeof(k));clear(&alternate,sizeof(alternate));
    std::puts("HKDF direction separation and AES-GCM public vectors: PASS");
}
