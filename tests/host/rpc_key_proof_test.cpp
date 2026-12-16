#include "RpcKeyProof.h"
#include <openssl/hmac.h>
#include <cassert>
#include <cstdio>
#include <cstring>
using namespace iotm_rpc::proof;
static bool mac(const uint8_t* key,const uint8_t* msg,size_t n,uint8_t* out) {
    unsigned len=0;
    return HMAC(EVP_sha256(),key,32,msg,n,out,&len) && len==32;
}
static void hex(const char* s,uint8_t* out){for(unsigned i=0;i<32;++i){unsigned x=0;assert(std::sscanf(s+2*i,"%2x",&x)==1);out[i]=x;}}
int main(){
    uint8_t key[32],request[64]={},out[64],expected[32];
    for(unsigned i=0;i<32;++i) key[i]=request[i]=i;
    const char* id="10995488-1458208";
    hex("9bf24affbf02158b97366cf5e33fdd3b583a6e22725458f501aba53a0cc095cc",expected);
    assert(tag(mac,false,key,id,request,request+32));
    assert(equalTag(request+32,expected));
    assert(answer(mac,key,id,request,64,out));
    assert(memcmp(request,out,32)==0);
    hex("f7451cede221a6ef8b24fe6ccce612787845b4c4404faf82dd875398faaa2f8a",expected);
    assert(equalTag(out+32,expected));
    assert(!equalTag(request+32,out+32));
    assert(!answer(mac,key,"other",request,64,out));
    assert(!answer(mac,key,id,request,63,out));
    assert(!answer(mac,key,id,request,65,out));
    request[0]^=1;assert(!answer(mac,key,id,request,64,out));request[0]^=1;
    request[63]^=1;assert(!answer(mac,key,id,request,64,out));request[63]^=1;
    key[0]^=1;assert(!answer(mac,key,id,request,64,out));key[0]^=1;
    assert(!answer(mac,key,id,nullptr,64,out));
    assert(!answer(mac,key,nullptr,request,64,out));
    assert(answer(mac,key,id,request,64,out));
    std::puts("15 proof checks passed (public fixture)");
}
