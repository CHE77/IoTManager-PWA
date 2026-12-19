// Public synthetic session only. Exercise G5 -> G4 -> G2 -> E2 without sockets.
#include "../../src/RpcSettingsBackend.cpp"
#include "settings_channel_fixture.h"

int main() {
    disk = Disk{};
    disk.live.bytes = R"({"name":"Узел","timezone":2,"weblogin":"u","webpass":"dummy"})";
    disk.stage.missing = disk.next.missing = disk.decision.missing = true;
    assert(recoverLocalSettingsAtBoot(true));
    ChannelFixture f;
    for (auto d : {Delivery::Unknown,Delivery::Retained}) {
        f.frame.delivery = d;
        f.check(Result::InvalidRequest);
    }
    f.frame.delivery = Delivery::NonRetained;
    --f.frame.size;
    f.check(Result::InvalidRequest);
    ++f.frame.size;
    ++f.material.binding.connection;
    f.check(Result::Unauthorized);
    --f.material.binding.connection;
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
    ChannelFixture revoked;
    revoked.authority.revokeAt = revoked.authority.samples + 4; // after sealing
    revoked.check(Result::Disabled,true);
    revoked.check(Result::Expired);
    ChannelFixture closed;
    sc::revoke(closed.session,closed.material);
    assert(closed.session.checkBinding(closed.target.binding) == Result::Expired);
    assert(!closed.material.binding.session);
    for (auto byte : closed.material.context) assert(!byte);
    assert(!session_keys::nonzero(closed.material.keys.clientToDevice));
    assert(!session_keys::nonzero(closed.material.keys.deviceToClient));
    closed.check(Result::Unauthorized);
    std::puts("SettingsSafe G5 authenticated records, exact topic, lifecycle and cleanup passed");
}
