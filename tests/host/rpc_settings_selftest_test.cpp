// G12 on the actual read/session backend, with a public OpenSSL fixture.
#include "../../src/RpcSettingsBackend.cpp"
#include "settings_channel_fixture.h"
#include "RpcSettingsSelfTest.h"

namespace {
struct NoCipher {
    static bool process(bool,const uint8_t*,const uint8_t*,const char*,size_t,
                        const uint8_t*,size_t,uint8_t*) { return false; }
};
}

int main() {
    disk = Disk{};
    disk.live.lookupError = true;
    disk.stage.lookupError = true;
    settingsFlashJson = "untouched";
    uint32_t ticks = UINT32_MAX - 15;
    auto clock = [&]() { ticks += 10; return ticks; };
    for (unsigned i = 0; i < 20; ++i) {
        settings_test::Probe probe;
        assert(!strcmp(probe.run<HostAead>(mac,clock),"PASS"));
        assert(probe.deriveUs == 10 && probe.readUs == 10);
        assertCleared(probe.session.material());
        assertCleared(probe.handoff);
        for (auto b : probe.work.response.bytes) assert(!b);
        for (auto b : probe.work.request) assert(!b);
        for (auto b : probe.reply.bytes) assert(!b);
    }
    settings_test::Probe failed;
    assert(!strcmp(failed.run<NoCipher>(mac,clock),"VECTOR"));
    settings_test::Probe unavailable;
    auto noMac = [](const uint8_t*,const uint8_t*,size_t,uint8_t*) { return false; };
    assert(!strcmp(unavailable.run<HostAead>(noMac,clock),"HANDOFF"));
    assert(!disk.opens && !disk.lookups && !disk.mutations && !disk.publications);
    assert(settingsFlashJson == "untouched" && Serial.log.empty());

    // Normal sessions in the very same binary still require E2 recovery.
    Authority authority;
    SettingsReadSession session(authority,authority.owner);
    assert(approveRead(session,100) == Result::Allow);
    ReadRequest request;
    request.binding = authority.state.binding;
    request.operation = Operation::ReadSettingsSafe;
    request.delivery = Delivery::NonRetained;
    request.sequence = 1;
    request.validEnvelope = true;
    SettingsSafe snapshot;
    assert(session.read(request,snapshot) == Result::Unavailable);
    assert(!snapshot.length);
    std::puts("G12 settings: 20 maximal G6 vectors, replay, cleanup and storage isolation passed");
}
