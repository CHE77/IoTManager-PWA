// I7. Only allowlisted public fields leave the synthetic provider.
#include "../../src/RpcSettingsBackend.cpp"
#include "settings_channel_fixture.h"

namespace {
struct BindingAuthority : Authority {
    bool revoke = false, invalid = false, tooLong = false;
    int calls = 0;
    BindingAuthority() {
        state.grant.settingsSafe = false;
        state.grant.bindings = true;
    }
    bool bindingPage(uint16_t page,BindingPage& out) override {
        ++calls;
        out.generation = 17;
        out.items = 1;
        out.widgets = 1;
        strcpy(out.id,"trend");
        strcpy(out.subtype,"Loging");
        strcpy(out.name,"chart1");
        strcpy(out.widget,"chart");
        strcpy(out.tab,"Дом");
        out.date = true;
        if (invalid) strcpy(out.tab,"bad\nlabel");
        if (tooLong) {
            memset(out.id,'x',40);
            memset(out.name,'x',40);
            memset(out.tab,'x',48);
        }
        if (revoke) ++state.grant.revision;
        return page<=2;
    }
};
}

int main() {
    namespace p = iotm_rpc::settings_protocol;
    const std::string topic="/Lab/Board/rpc/v1/reader_1/bindings/get";
    BindingAuthority auth;
    SettingsReadSession session(auth,auth.owner);
    auto& state=auth.state;
    const auto before=disk;
    ReadConsent prompt;
    state.grant.catalog=true;
    assert(session.prepare(1000,prompt)==Result::Unauthorized);
    state.grant.catalog=false;
    assert(session.prepare(1000,prompt)==Result::Allow);
    assert(prompt.operation==Operation::ReadBindings);
    prompt.operation=Operation::ReadCatalog;
    assert(session.approve(prompt)==Result::Unauthorized);
    ++state.binding.session;
    assert(approveRead(session,1000)==Result::Allow);
    p::Target target;
    target.root="/Lab/Board";
    target.principal="reader_1";
    target.binding=state.binding;
    uint8_t bytes[]={1,4,0,0,0,1,0,0,0,0,0,0};
    p::Incoming in;
    in.binding=state.binding;
    in.bytes=bytes;
    in.size=sizeof(bytes);
    in.verified=true;
    in.delivery=Delivery::NonRetained;
    p::Reply out;
    auto run=[&](const std::string& route,Result expected){
        in.topic=route.data();
        in.topicSize=route.size();
        assert(p::handle(session,target,in,out)==expected);
        if (expected!=Result::Allow) {
            assert(!out.size && !out.topic[0]);
            for (auto b:out.bytes) assert(!b);
            return std::string();
        }
        assert(out.size>p::responseHeader && out.size<=261);
        assert(std::string(out.topic)=="/Lab/Board/rpc/v1/reader_1/bindings/reply");
        assert(out.bytes[1]==0x84 && out.bytes[5]==bytes[5]);
        return std::string(reinterpret_cast<char*>(out.bytes+p::responseHeader),out.size-p::responseHeader);
    };
    const std::string catalog="/Lab/Board/rpc/v1/reader_1/catalog/get";
    run(catalog,Result::InvalidRequest);
    bytes[1]=3;
    run(topic,Result::InvalidRequest);
    run(catalog,Result::Unsupported);
    bytes[1]=4;
    in.delivery=Delivery::Retained;
    run(topic,Result::InvalidRequest);
    in.delivery=Delivery::NonRetained;
    assert(!auth.calls);
    assert(run(topic,Result::Allow)==R"({"generation":17,"page":0,"items":1,"widgets":1})");
    run(topic,Result::Replay);
    bytes[9]=16;
    bytes[11]=1;
    ++bytes[5];
    run(topic,Result::RevisionConflict);
    bytes[9]=17;
    ++bytes[5];
    assert(run(topic,Result::Allow)==R"({"generation":17,"page":1,"items":1,"widgets":1,"entry":{"id":"trend","subtype":"Loging","widget":"chart1"}})");
    bytes[11]=2;
    ++bytes[5];
    assert(run(topic,Result::Allow)==R"({"generation":17,"page":2,"items":1,"widgets":1,"entry":{"id":"trend","name":"chart1","widget":"chart","tab":"Дом","date":true}})");
    auth.invalid=true;
    ++bytes[5];
    run(topic,Result::Unavailable);
    auth.invalid=false;
    auth.tooLong=true;
    ++bytes[5];
    run(topic,Result::Unavailable);
    auth.tooLong=false;
    auth.revoke=true;
    ++bytes[5];
    run(topic,Result::Unauthorized);
    ++state.binding.session;
    state.grant.bindings=false;
    state.grant.catalog=true;
    assert(approveRead(session,1000)==Result::Allow);
    target.binding=in.binding=state.binding;
    run(topic,Result::Unsupported);
    assert(disk.lookups==before.lookups && disk.opens==before.opens &&
           disk.mutations==before.mutations && disk.publications==before.publications);
    puts("I7 grant, projection, size, generation, replay and revocation passed");
}
