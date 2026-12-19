#pragma once
// Stand-in for the three streaming operations in the ESP8266 adapter.
#include <openssl/evp.h>
struct br_sha256_context {
    EVP_MD_CTX* ctx = EVP_MD_CTX_new();
    ~br_sha256_context() { EVP_MD_CTX_free(ctx); }
};
inline void br_sha256_init(br_sha256_context* c) {
    assert(c->ctx && EVP_DigestInit_ex(c->ctx,EVP_sha256(),nullptr) == 1);
}
inline void br_sha256_update(br_sha256_context* c,const void* data,size_t n) {
    assert(EVP_DigestUpdate(c->ctx,data,n) == 1);
}
inline void br_sha256_out(br_sha256_context* c,void* out) {
    assert(EVP_DigestFinal_ex(c->ctx,static_cast<unsigned char*>(out),nullptr) == 1);
}
