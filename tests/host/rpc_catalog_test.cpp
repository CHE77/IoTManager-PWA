// I6. No physical files, broker or live credentials.
#include "../../src/RpcSettingsBackend.cpp"
#include "settings_channel_fixture.h"

namespace {
struct CatalogAuthority : Authority {
    unsigned calls = 0;
    bool revoke = false, invalid = false, available = true;
    uint16_t count = 1;
    CatalogAuthority() {
        state.grant.settingsSafe = false;
        state.grant.catalog = true;
    }
    bool catalogPage(uint16_t page,CatalogPage& out) override {
        ++calls;
        out.generation = 9;
        out.items = out.widgets = count;
        if (page <= count) {
            strcpy(out.id,"var");
            strcpy(out.kind,"Variable");
            strcpy(out.type,"Reading");
        } else {
            strcpy(out.id,"text");
            strcpy(out.kind,"anydata");
            strcpy(out.type,"not-exported");
        }
        if (invalid) memset(out.id,'a',sizeof(out.id));
        if (revoke) ++state.grant.revision;
        return available;
    }
};
}

int main() {
    namespace p = iotm_rpc::settings_protocol;
    const std::string topic = "/Lab/Board/rpc/v1/reader_1/catalog/get";
    CatalogAuthority authority;
    SettingsReadSession session(authority,authority.owner);
    auto& state = authority.state;
    ReadConsent prompt;
    const auto before = disk;
    state.grant.configIndex = true;
    assert(session.prepare(1000,prompt)==Result::Unauthorized);
    state.grant.configIndex = false;
    assert(session.prepare(1000,prompt)==Result::Allow);
    assert(prompt.operation==Operation::ReadCatalog);
    prompt.operation = Operation::ReadConfigIndex;
    assert(session.approve(prompt)==Result::Unauthorized);
    ++state.binding.session;
    assert(approveRead(session,1000)==Result::Allow);
    p::Target target;
    target.root = "/Lab/Board";
    target.principal = "reader_1";
    target.binding = state.binding;
    p::Incoming in;
    uint8_t bytes[] = {1,3,0,0,0,1,0,0,0,0,0,0};
    in.binding = target.binding;
    in.bytes = bytes;
    in.size = sizeof(bytes);
    in.verified = true;
    in.delivery = Delivery::NonRetained;
    p::Reply out;
    auto run = [&](const std::string& route,Result expected) {
        in.topic = route.data();
        in.topicSize = route.size();
        assert(p::handle(session,target,in,out)==expected);
        if (expected!=Result::Allow) {
            assert(!out.size && !out.topic[0]);
            for (auto b : out.bytes) assert(!b);
            return std::string();
        }
        assert(out.size>p::responseHeader && out.size<=261);
        assert(std::string(out.topic)=="/Lab/Board/rpc/v1/reader_1/catalog/reply");
        assert(out.bytes[1]==0x83 && out.bytes[5]==bytes[5]);
        return std::string(reinterpret_cast<char*>(out.bytes+p::responseHeader),out.size-p::responseHeader);
    };
    run(topic+"/extra",Result::InvalidRequest);
    run("/Lab/Board/rpc/v1/reader_1/configIndex/get",Result::InvalidRequest);
    in.size = 6;
    run(topic,Result::InvalidRequest);
    in.size = sizeof(bytes);
    in.delivery = Delivery::Retained;
    run(topic,Result::InvalidRequest);
    in.delivery = Delivery::NonRetained;
    bytes[11] = 1;
    run(topic,Result::InvalidRequest); // row requires generation
    bytes[11] = 0;
    assert(!authority.calls);
    assert(run(topic,Result::Allow)==R"({"generation":9,"page":0,"items":1,"widgets":1})");
    run(topic,Result::Replay);
    assert(authority.calls==1);
    ++bytes[5];
    bytes[9] = 8;
    run(topic,Result::InvalidRequest); // header must discover the generation
    bytes[11] = 1;
    run(topic,Result::RevisionConflict);
    bytes[9] = 9;
    run(topic,Result::Replay);
    ++bytes[5];
    assert(run(topic,Result::Allow)==R"({"generation":9,"page":1,"items":1,"widgets":1,"entry":{"id":"var","subtype":"Variable","type":"Reading"}})");
    ++bytes[5];
    bytes[11] = 2;
    assert(run(topic,Result::Allow)==R"({"generation":9,"page":2,"items":1,"widgets":1,"entry":{"name":"text","widget":"anydata"}})");
    ++bytes[5];
    bytes[11] = 3;
    run(topic,Result::InvalidRequest);
    authority.count = 129;
    ++bytes[5];
    run(topic,Result::Unavailable);
    authority.count = 128;
    bytes[10] = 1;
    bytes[11] = 1;
    ++bytes[5];
    run(topic,Result::InvalidRequest); // 257
    bytes[11] = 0;
    run(topic,Result::Allow); // last page
    ++bytes[5];
    authority.invalid = true;
    run(topic,Result::Unavailable);
    ++bytes[5];
    authority.invalid = false;
    authority.available = false;
    run(topic,Result::Unavailable);
    ++bytes[5];
    authority.available = true;
    authority.revoke = true;
    run(topic,Result::Unauthorized);
    ++state.binding.session;
    state.grant.catalog = false;
    state.grant.configIndex = true;
    assert(approveRead(session,1000)==Result::Allow);
    target.binding = in.binding = state.binding;
    run(topic,Result::Unsupported);
    assert(disk.lookups==before.lookups && disk.opens==before.opens &&
           disk.mutations==before.mutations && disk.publications==before.publications);
    puts("I6 catalog scope, generation, bounds, projected fields and revocation passed");
}
