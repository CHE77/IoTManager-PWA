#include "LocalSettingsMode.h"
#if IOTM_RPC_SETTINGS_SELFTEST
#include <Arduino.h>
#include <new>
#include "RpcSettingsBackend.h"
#include "RpcSettingsSelfTest.h"
#include "RpcSettingsAead.h"
#include "RpcKeyProofEmbedded.h"

namespace iotm_rpc {
namespace {
struct MemorySample {
    uint32_t free = ESP.getFreeHeap();
#ifdef ESP8266
    uint32_t block = ESP.getMaxFreeBlockSize();
#else
    uint32_t block = ESP.getMaxAllocHeap();
#endif
};
}

void runSettingsSelfTest() {
    const MemorySample before;
    auto* probe = new(std::nothrow) settings_test::Probe;
    if (!probe) {
        Serial.println(F("G12 settings: SKIP_MEMORY"));
        return;
    }
    const MemorySample allocated;
    const auto start = micros();
    const char* result = probe->run<settings_channel::DeviceAead>(proof::nativeMac,micros);
    const uint32_t total = micros() - start;
    const uint32_t derive = probe->deriveUs, read = probe->readUs;
    delete probe;
    const MemorySample after;
    Serial.printf("G12 settings: %s bytes=%u us(total/derive/read)=%lu/%lu/%lu\n",
        result,unsigned(sizeof(settings_test::Probe)),
        (unsigned long)total,(unsigned long)derive,(unsigned long)read);
    Serial.printf("G12 heap(before/allocated/after)=%lu/%lu/%lu block=%lu/%lu/%lu\n",
        (unsigned long)before.free,(unsigned long)allocated.free,(unsigned long)after.free,
        (unsigned long)before.block,(unsigned long)allocated.block,(unsigned long)after.block);
    yield();
}
} // namespace iotm_rpc
#endif
