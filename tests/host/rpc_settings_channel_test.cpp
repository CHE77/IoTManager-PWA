// Public synthetic session only. Exercise G5 -> G4 -> G2 -> E2 without sockets.
#include "../../src/RpcSettingsBackend.cpp"
#include "settings_channel_fixture.h"

namespace {
void checkHandoff() {
    Authority a;
    SettingsReadSession session(a,a.owner);
    sc::Material handoff;
    auto fill = [&] {
        handoff.binding = a.state.binding;
        handoff.keys.clientToDevice[0] = 1;
        handoff.keys.deviceToClient[0] = 2;
        handoff.context[0] = 3;
    };
    auto expect = [&](Result expected) {
        assert(session.install(handoff) == expected);
        assertCleared(handoff);
    };
    fill();
    expect(Result::Expired);
    ReadConsent prompt;
    assert(session.prepare(100,prompt) == Result::Allow);
    fill();
    expect(Result::Disabled);
    assert(session.approve(prompt) == Result::Allow);
    fill();
    ++handoff.binding.connection;
    expect(Result::Unauthorized);
    fill();
    handoff.keys.clientToDevice[0] = 0;
    expect(Result::Unauthorized);
    fill();
    handoff.keys.deviceToClient[0] = 1;
    expect(Result::Unauthorized);
    assertCleared(session.material());
    fill();
    expect(Result::Allow);
    fill();
    handoff.keys.clientToDevice[0] = 4;
    expect(Result::Replay);
    assert(session.material().keys.clientToDevice[0] == 1);
    ++a.state.binding.session;
    assert(session.prepare(100,prompt) == Result::Allow);
    assertCleared(session.material());
    a.state.nowMs += 100;
    session.tick();
    assert(session.approve(prompt) == Result::Expired);
    assert(session.prepare(100,prompt) == Result::Replay);
}
}

int main() {
    disk = Disk{};
    disk.live.bytes = R"({"name":"Узел","timezone":2,"weblogin":"u","webpass":"dummy"})";
    disk.stage.missing = disk.next.missing = disk.decision.missing = true;
    assert(recoverLocalSettingsAtBoot(true));
    checkHandoff();
    ChannelFixture f;
    for (auto d : {Delivery::Unknown,Delivery::Retained}) {
        f.frame.delivery = d;
        f.check(Result::InvalidRequest);
    }
    f.frame.delivery = Delivery::NonRetained;
    --f.frame.size;
    f.check(Result::InvalidRequest);
    ++f.frame.size;
    ++f.target.binding.connection;
    f.check(Result::Unauthorized);
    --f.target.binding.connection;
    auto original = f.frame.topic;
    f.frame.topic = "/Lab/Board-2/rpc/v1/reader_1/settingsSafe/get";
    f.check(Result::Unauthorized);
    f.frame.topic = original;
    for (unsigned i : {0u,4u,25u}) {
        f.packet[i] ^= 1;
        f.check(Result::Unauthorized);
        f.packet[i] ^= 1;
    }
    f.check(Result::Allow,true);
    assert(!strcmp(f.reply.topic,"/Lab/Board-1/rpc/v1/reader_1/settingsSafe/reply"));
    const char expected[] = "01020304aabdbbfbed1a2263a0cdec5dfa5b09bb02a8e3836f76198b13d5f0487a4a2e251e2b56288e9402d2bc74bcf9fa070f19cda55e402f518a4c57c77c167546e98c324549cea718ad79c805e605489dd5e338b2d0b211b5";
    assert(2*f.reply.size == sizeof(expected)-1);
    for (size_t i=0; i<f.reply.size; ++i) {
        unsigned v;
        assert(std::sscanf(expected+2*i,"%2x",&v)==1 && f.reply.bytes[i]==v);
    }
    f.check(Result::Replay);
    f.authority.state.nowMs = 1000;
    f.check(Result::Expired);
    assertCleared(f.session.material());
    ChannelFixture revoked;
    revoked.authority.revokeAt = revoked.authority.samples + 4; // after sealing
    revoked.check(Result::Disabled,true);
    assertCleared(revoked.session.material());
    revoked.check(Result::Expired);
    ChannelFixture closed;
    closed.session.close();
    assert(closed.session.checkBinding(closed.target.binding) == Result::Expired);
    assertCleared(closed.session.material());
    closed.check(Result::Expired);
    std::puts("SettingsSafe G5 authenticated records, exact topic, lifecycle and cleanup passed");
}
