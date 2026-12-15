// Standalone diagnostic only. All keys and data below are public test fixtures.
// Not part of IoTManager firmware. No networking, filesystem or actuator code.
#include <Arduino.h>
#include <cstring>
#if defined(ESP8266)
#include <bearssl/bearssl.h>
#elif defined(ESP32)
#include <mbedtls/gcm.h>
#else
#error Unsupported target
#endif

static const char ciphertextHex[] =
    "4703d418c1e0c41c85489d80bde4766293c79527e46e496b207eff9e01741ead2"
    "1318cdf8be434bf5c8d55c6a4aa0617de6852be6ee395ed07ae102224decbd1b"
    "07d843997946026541de025a3c240a768db9b312236053fa5a4c49724ade7d2ab"
    "993b85c024ae7df67554d924184f10ca1610d897b053ed35862db6fe9b10713bd"
    "3824530524dd48068c22ab157c24da66571a6a18405dd14c672ec664f77713336"
    "3cb64d5a6ad90fca7751732d28142d7f78913f1ec50bdd667a7ccd78094cd38d"
    "4839c918100eff9f192d768c174b31af2aa5e9d56c26a948401c9d955125a3c2"
    "364c02c5e5c2baae52e359fc92be58624b8669c57f52ef929d887761bc7e";
static const char tagHex[] = "4ec6ffbb14e02036027423691995d150";
static_assert(sizeof(ciphertextHex) == 513, "256-byte fixture");
static_assert(sizeof(tagHex) == 33, "16-byte tag");
static uint8_t key[32], iv[12], input[256], tag[16], output[256];
static uint8_t aad[] = "IoTManager RPC test";
static unsigned passed = 0, total = 0;

static unsigned hex(char c) {
    return c >= 'a' ? unsigned(c - 'a' + 10) : unsigned(c - '0');
}
static void decode(const char* s, uint8_t* dst, size_t len) {
    for (size_t i = 0; i < len; ++i) dst[i] = uint8_t((hex(s[2*i]) << 4) | hex(s[2*i+1]));
}

static bool verifyFixture() {
    bool ok = false;
#if defined(ESP8266)
    br_aes_ct_ctr_keys aes;
    br_gcm_context gcm;
    br_aes_ct_ctr_init(&aes, key, sizeof(key));
    br_gcm_init(&gcm, &aes.vtable, br_ghash_ctmul32);
    br_gcm_reset(&gcm, iv, sizeof(iv));
    br_gcm_aad_inject(&gcm, aad, sizeof(aad) - 1);
    br_gcm_flip(&gcm);
    memcpy(output, input, sizeof(input));
    br_gcm_run(&gcm, 0, output, sizeof(output));
    ok = br_gcm_check_tag(&gcm, tag) == 1;
#elif defined(ESP32)
    mbedtls_gcm_context gcm;
    mbedtls_gcm_init(&gcm);
    if (mbedtls_gcm_setkey(&gcm, MBEDTLS_CIPHER_ID_AES, key, 256) == 0) {
        ok = mbedtls_gcm_auth_decrypt(&gcm, sizeof(input), iv, sizeof(iv),
              aad, sizeof(aad) - 1, tag, sizeof(tag), input, output) == 0;
    }
    mbedtls_gcm_free(&gcm);
#endif
    if (!ok) memset(output, 0, sizeof(output));
    return ok;
}
static void check(const char* label, bool ok) {
    ++total;
    if (ok) ++passed;
    Serial.printf("%s: %s\n", label, ok ? "PASS" : "FAIL");
}
static bool expectedPlaintext() {
    for (size_t i = 0; i < sizeof(output); ++i)
        if (output[i] != uint8_t(i)) return false;
    return true;
}
void setup() {
    Serial.begin(115200);
    delay(1000);
#if defined(ESP8266)
    Serial.println("RPC crypto probe: ESP8266 BearSSL");
    Serial.printf("Context bytes: %u\n", unsigned(sizeof(br_gcm_context) + sizeof(br_aes_ct_ctr_keys)));
#elif defined(ESP32)
    Serial.println("RPC crypto probe: ESP32 Mbed TLS");
    Serial.printf("Context bytes (excluding internal allocations): %u\n", unsigned(sizeof(mbedtls_gcm_context)));
#endif
    for (size_t i = 0; i < sizeof(key); ++i) key[i] = uint8_t(i);
    for (size_t i = 0; i < sizeof(iv); ++i) iv[i] = uint8_t(i);
    decode(ciphertextHex, input, sizeof(input));
    decode(tagHex, tag, sizeof(tag));
    check("Reference vector", verifyFixture() && expectedPlaintext());
    key[0] ^= 1; check("Reject incorrect key", !verifyFixture()); key[0] ^= 1;
    iv[0] ^= 1; check("Reject incorrect IV", !verifyFixture()); iv[0] ^= 1;
    aad[0] ^= 1; check("Reject modified AAD", !verifyFixture()); aad[0] ^= 1;
    input[0] ^= 1; check("Reject modified ciphertext", !verifyFixture()); input[0] ^= 1;
    tag[0] ^= 1; check("Reject modified tag", !verifyFixture()); tag[0] ^= 1;
    check("Restored reference", verifyFixture() && expectedPlaintext());

    const uint32_t heapBefore = ESP.getFreeHeap();
    uint32_t elapsed = 0;
    bool benchmarkOk = true;
    for (unsigned i = 0; i < 100; ++i) {
        const uint32_t start = micros();
        if (!verifyFixture()) benchmarkOk = false;
        elapsed += uint32_t(micros() - start);
        yield();
    }
    const uint32_t heapAfter = ESP.getFreeHeap();
    check("Repeated decryption", benchmarkOk);
    Serial.printf("Average AES-GCM verify, 256 bytes: %lu us\n", (unsigned long)(elapsed / 100));
    Serial.printf("Free heap before/after: %lu / %lu bytes\n",
                  (unsigned long)heapBefore, (unsigned long)heapAfter);
    Serial.printf("RESULT: %u/%u\n", passed, total);
    memset(output, 0, sizeof(output));
}
void loop() { delay(1000); }
