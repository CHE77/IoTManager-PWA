// G4 through the E2 settings projection, with a synthetic authenticated peer.
#include "../../src/RpcSettingsBackend.cpp"
#include "RpcSettingsProtocol.h"
#include "read_consent_fixture.h"
#include <cassert>
#include <cstdio>
#include <string>
using namespace iotm_rpc;
namespace protocol = iotm_rpc::settings_protocol;

namespace {
struct Authority : ReadAuthority {
    ReadState state;
    Authority() {
        state.deviceTlsVerified = state.clientWssVerified = true;
        state.authenticatedPrivateSession = state.cleanSession = true;
        state.brokerRejectsRetainedRequests = true;
        state.owner.login = 7;
        state.owner.verifiedLocalOwner = true;
        state.owner.device = state.binding.device = state.grant.device = 1;
        state.binding.principal = state.grant.principal = 2;
        state.binding.connection = 3;
        state.binding.session = 4;
        state.grant.revision = 5;
        state.grant.role = ReadRole::Viewer;
        state.grant.settingsSafe = true;
    }
    ReadState current() override { return state; }
};
std::string hex(const protocol::Reply& reply) {
    const char digits[] = "0123456789abcdef";
    std::string result;
    for (size_t i = 0; i < reply.size; ++i) {
        result += digits[reply.bytes[i] >> 4];
        result += digits[reply.bytes[i] & 15];
    }
    return result;
}
}

int main() {
    disk = Disk{};
    disk.live.bytes = R"({"name":"Узел","timezone":2,"weblogin":"u","webpass":"dummy"})";
    disk.stage.missing = disk.next.missing = disk.decision.missing = true;
    assert(recoverLocalSettingsAtBoot(true));
    Authority authority;
    SettingsReadSession session(authority);
    assert(approveRead(session,1000) == Result::Allow);
    protocol::Target target;
    target.root = "/Lab/Board-1";
    target.principal = "reader_1";
    target.binding = authority.state.binding;
    const std::string topic = "/Lab/Board-1/rpc/v1/reader_1/settingsSafe/get";
    uint8_t bytes[] = {1,1,1,2,3,4,0};
    protocol::Incoming in;
    in.binding = target.binding;
    in.delivery = Delivery::NonRetained;
    in.bytes = bytes;
    in.size = 6;
    protocol::Reply reply;
    auto run = [&](const std::string& path,Result expected) {
        in.topic = path.data();
        in.topicSize = path.size();
        const auto before = disk;
        reply.bytes[0] = 42;
        reply.topic[0] = 'x';
        reply.size = 1;
        assert(protocol::handle(session,target,in,reply) == expected);
        assert(before.mutations == disk.mutations && before.publications == disk.publications);
        if (expected == Result::Allow) {
            assert(reply.size > protocol::responseHeader && reply.size <= sizeof(reply.bytes));
            return;
        }
        assert(before.opens == disk.opens && before.lookups == disk.lookups);
        assert(!reply.size);
        for (auto v : reply.bytes) assert(!v);
        for (auto c : reply.topic) assert(!c);
    };
    run(topic,Result::Unauthorized);
    in.verified = true;
    ++in.binding.principal;
    run(topic,Result::Unauthorized);
    ++target.binding.principal;
    run(topic,Result::Unauthorized); // route and peer match each other but not the lease
    target.binding = in.binding = authority.state.binding;
    for (auto delivery : {Delivery::Unknown,Delivery::Retained}) {
        in.delivery = delivery;
        run(topic,Result::InvalidRequest);
    }
    in.delivery = Delivery::NonRetained;
    for (auto n : {0,1,5,7,255}) {
        in.size = n;
        run(topic,Result::InvalidRequest);
    }
    in.size = 6;
    for (int i : {0,1}) {
        bytes[i] = 2;
        run(topic,Result::InvalidRequest);
        bytes[i] = 1;
    }
    memset(bytes+2,0,4);
    run(topic,Result::InvalidRequest);
    for (int i = 0; i < 4; ++i) bytes[i+2] = i+1;
    for (auto path : {topic+"x",topic+'\0',topic.substr(1),topic.substr(0,topic.size()-1),
                      std::string("/Lab/Board-2/rpc/v1/reader_1/settingsSafe/get"),
                      std::string("/Lab/Board-1/rpc/v1/reader_2/settingsSafe/get")})
        run(path,Result::InvalidRequest);
    for (auto bad : {"", "a/b", "+", "#", "a b"}) {
        target.principal = bad;
        run(std::string(target.root)+"/rpc/v1/"+bad+"/settingsSafe/get",Result::InvalidRequest);
    }
    target.principal = "reader_1";
    for (auto bad : {"Lab/Board", "/Lab//Board", "/Lab/+", "/Lab/", "//Board", "/Lab"}) {
        target.root = bad;
        run(std::string(bad)+"/rpc/v1/reader_1/settingsSafe/get",Result::InvalidRequest);
    }
    target.root = "/Lab/Board-1";
    run(topic,Result::Allow);
    assert(!strcmp(reply.topic,"/Lab/Board-1/rpc/v1/reader_1/settingsSafe/reply"));
    assert(hex(reply) == "018101020304cd936cb0f68068f5b63e1962ee0beeabaaebaac2cf0b22376157de073eb3c5d17b226e616d65223a22d0a3d0b7d0b5d0bb222c2274696d657a6f6e65223a327d");
    run(topic,Result::Replay);
    const std::string suffix = "/rpc/v1/reader_1/settingsSafe/reply";
    std::string root = "/" + std::string(100,'x') + "/" +
        std::string(protocol::maxTopic-suffix.size()-102,'y');
    memset(bytes+2,255,4);
    auto longRoot = root+"z";
    target.root = longRoot.c_str();
    run(longRoot+"/rpc/v1/reader_1/settingsSafe/get",Result::InvalidRequest);
    target.root = root.c_str();
    run(root+"/rpc/v1/reader_1/settingsSafe/get",Result::Allow);
    assert(reply.topic == root+suffix && reply.bytes[2] == 255 && reply.bytes[5] == 255);
    std::puts("SettingsSafe G4 exact routes, bounded request and shared reply vector passed");
}
