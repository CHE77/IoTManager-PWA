// I5. Synthetic metadata source only, no on-device storage.
#include "../../src/RpcSettingsBackend.cpp"
#include "settings_channel_fixture.h"

namespace {
struct IndexAuthority : Authority {
    ConfigIndex index;
    bool available = true;
    bool revoke = false;
    unsigned measurements = 0;
    IndexAuthority() {
        state.grant.settingsSafe = false;
        state.grant.configIndex = true;
        index.generation = 1;
        index.items = 35;
        index.widgets = 36;
        index.config = 50;
        index.layout = 191;
        index.scenario = 23;
    }
    bool measureConfig(ConfigIndex& out) override {
        ++measurements;
        out = index;
        if (revoke) ++state.grant.revision;
        return available;
    }
};
}

int main() {
    namespace p = iotm_rpc::settings_protocol;
    const std::string topic = "/Lab/Board/rpc/v1/reader_1/configIndex/get";
    const std::string settings = "/Lab/Board/rpc/v1/reader_1/settingsSafe/get";
    IndexAuthority authority;
    SettingsReadSession session(authority,authority.owner);
    ReadConsent prompt;
    const auto before = disk;
    auto& state = authority.state;
    state.grant.settingsSafe = true;
    assert(session.prepare(1000,prompt) == Result::Unauthorized); // mixed scopes
    state.grant.settingsSafe = false;
    assert(session.prepare(1000,prompt) == Result::Allow);
    assert(prompt.operation == Operation::ReadConfigIndex);
    prompt.operation = Operation::ReadSettingsSafe;
    assert(session.approve(prompt) == Result::Unauthorized);
    ++state.binding.session;
    assert(approveRead(session,1000) == Result::Allow);
    p::Target target;
    target.binding = state.binding;
    target.root = "/Lab/Board";
    target.principal = "reader_1";
    uint8_t bytes[] = {1,2,0,0,0,1};
    p::Incoming in;
    in.binding = target.binding;
    in.delivery = Delivery::NonRetained;
    in.bytes = bytes;
    in.size = sizeof(bytes);
    p::Reply reply;
    auto run = [&](const std::string& path,Result expected) {
        in.topic = path.data();
        in.topicSize = path.size();
        assert(p::handle(session,target,in,reply) == expected);
        if (expected == Result::Allow) {
            assert(reply.size > p::responseHeader && reply.size <= p::responseHeader+128);
            assert(std::string(reply.topic) == "/Lab/Board/rpc/v1/reader_1/configIndex/reply");
            assert(reply.bytes[0] == 1 && reply.bytes[1] == 0x82 && reply.bytes[5] == bytes[5]);
        } else {
            assert(!reply.size && !reply.topic[0]);
            for (auto b : reply.bytes) assert(!b);
        }
    };
    run(topic,Result::Unauthorized);
    in.verified = true;
    run(settings,Result::InvalidRequest);
    run(topic+"/extra",Result::InvalidRequest);
    in.delivery = Delivery::Retained;
    run(topic,Result::InvalidRequest);
    in.delivery = Delivery::NonRetained;
    bytes[1] = 1;
    run(topic,Result::InvalidRequest);
    run(settings,Result::Unsupported);
    bytes[1] = 2;
    assert(!authority.measurements);
    run(topic,Result::Allow);
    assert(std::string(reinterpret_cast<char*>(reply.bytes+p::responseHeader),
        reply.size-p::responseHeader) ==
        R"({"generation":1,"items":35,"widgets":36,"config":50,"layout":191,"scenario":23})");
    run(topic,Result::Replay);
    assert(authority.measurements == 1);
    ++bytes[5];
    authority.available = false;
    run(topic,Result::Unavailable);
    authority.available = true;
    run(topic,Result::Replay);
    auto& i = authority.index;
    i.items = i.widgets = i.config = i.layout = ConfigIndex::documentLimit;
    i.scenario = 0;
    i.generation = UINT32_MAX;
    ++bytes[5];
    run(topic,Result::Allow);
    i.scenario = 1;
    ++bytes[5];
    run(topic,Result::Unavailable);
    i.layout = 2;
    i.scenario = UINT32_MAX;
    assert(!i.valid());
    i.scenario = 0;
    i.generation = 0;
    assert(!i.valid());
    i.generation = 2;
    authority.revoke = true;
    ++bytes[5];
    run(topic,Result::Unauthorized);
    assert(!reply.size);
    assert(disk.lookups == before.lookups && disk.opens == before.opens &&
           disk.mutations == before.mutations && disk.publications == before.publications);
    ++state.binding.session;
    state.grant.configIndex = false;
    state.grant.settingsSafe = true;
    assert(approveRead(session,1000) == Result::Allow);
    target.binding = in.binding = state.binding;
    run(topic,Result::Unsupported);
    state.grant.configIndex = true;
    state.grant.settingsSafe = false;
    run(topic,Result::Unauthorized); // changed scope with unchanged grant revision
    puts("I5 separate grants, exact routes, limits, replay and mid-read revocation passed");
}
