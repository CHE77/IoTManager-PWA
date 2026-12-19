// Real E2 backend and ArduinoJson, in-memory filesystem and synthetic data only.
#include "../../src/RpcSettingsBackend.cpp"
#include <openssl/sha.h>
#include <cassert>
#include <cstdio>
#include <string>

using namespace iotm_rpc;

namespace {
const std::string first =
    R"({"name":"Lab","timezone":2,"weblogin":"u","webpass":"dummy","wifi":["private"],)"
    R"("mqttPass":"private","scenario":"private","nested":{"name":"private","timezone":9}})";
Context viewer() {
    Context c;
    c.localOptIn = c.authenticated = c.privateChannel = true;
    c.deviceAndPrincipalBound = c.validEnvelope = c.readScope = true;
    return c;
}
void boot(const std::string& json) {
    disk=Disk{};
    disk.live.bytes=json;
    disk.stage.missing=disk.next.missing=disk.decision.missing=true;
    recoveryChecked=recoveryReady=recoveryCanStart=false;
    assert(recoverLocalSettingsAtBoot(true));
    settingsFlashJson=R"({"name":"RAM only","ip":"private"})";
    Serial.log.clear();
}
SettingsSafe read(SessionLease& lease,uint32_t seq,Result expected,
                  Context c=viewer(),Delivery delivery=Delivery::NonRetained,uint64_t now=101) {
    SettingsSafe out;
    memset(out.json,'x',sizeof(out.json));
    memset(out.revision,1,sizeof(out.revision));
    out.length=99;
    const auto before=disk;
    const auto log=Serial.log;
    const auto ram=settingsFlashJson;
    assert(readSettingsSafe(c,delivery,lease,now,seq,out)==expected);
    assert(disk.mutations==before.mutations && disk.publications==before.publications);
    assert(disk.live.bytes==before.live.bytes && disk.decision.bytes==before.decision.bytes);
    assert(log==Serial.log && ram==settingsFlashJson);
    if (expected==Result::Allow) {
        assert(out.length && out.length==strlen(out.json) && out.length<sizeof(out.json));
        unsigned char hash[32];
        SHA256(reinterpret_cast<const unsigned char*>(out.json),out.length,hash);
        assert(!memcmp(hash,out.revision,32));
    } else {
        assert(out.length==0);
        for (auto v:out.json) assert(!v);
        for (auto v:out.revision) assert(!v);
        if (expected!=Result::Unavailable)
            assert(before.opens==disk.opens && before.lookups==disk.lookups);
    }
    return out;
}
void save(const std::string& json) {
    const char* reason=nullptr;
    assert(saveLocalSettingsTransaction(reinterpret_cast<const uint8_t*>(json.data()),
        json.size(),reason)==SettingsCommit::Committed);
}
}

int main() {
    SessionLease lease;
    assert(lease.open(100,1000));
    read(lease,1,Result::Unavailable); // boot not checked
    boot(first);
    assert(lease.open(100,1000));
    read(lease,1,Result::Disabled,Context{});
    for (auto field : {&Context::authenticated,&Context::privateChannel,&Context::deviceAndPrincipalBound}) {
        auto c=viewer(); c.*field=false;
        read(lease,1,Result::Unauthorized,c);
    }
    auto c=viewer(); c.validEnvelope=false;
    read(lease,1,Result::InvalidRequest,c);
    read(lease,1,Result::InvalidRequest,viewer(),Delivery::Retained);
    read(lease,1,Result::InvalidRequest,viewer(),Delivery::Unknown);
    read(lease,0,Result::InvalidRequest);
    c=viewer(); c.readScope=false; c.adminScope=true;
    read(lease,1,Result::Unauthorized,c);
    read(lease,1,Result::Replay);
    const auto initial=read(lease,2,Result::Allow);
    assert(std::string(initial.json)==R"({"name":"Lab","timezone":2})");
    c=viewer(); c.liveLease=c.freshRequest=true;
    read(lease,2,Result::Replay,c);
    read(lease,3,Result::Expired,c,Delivery::NonRetained,1100);
    read(lease,4,Result::Expired,c);
    assert(lease.open(100,1000));
    {
        LocalSettingsWriteGate::Lease writer(localSettingsGate);
        assert(writer.acquired());
        read(lease,1,Result::Busy);
        writer.finish(SettingsCommit::NotCommitted);
    }
    read(lease,1,Result::Replay);
    disk.live.wrongSize=true;
    read(lease,2,Result::Unavailable);
    disk.live.wrongSize=false;
    assert(lease.open(100,1000));
    disk.live.failAt=4;
    read(lease,2,Result::Unavailable);
    disk.live.failAt=std::string::npos;
    read(lease,2,Result::Replay);
    disk.live.bytes[9]='X';
    read(lease,3,Result::Unavailable);
    disk.live.bytes=first;
    disk.next.lookupError=true;
    read(lease,4,Result::Unavailable);
    disk.next.lookupError=false;
    disk.stage.missing=false;
    read(lease,5,Result::Unavailable);
    disk.stage.missing=true;
    assert(localSettingsGate.available());
    save(R"({"name":"Lab","weblogin":"different","webpass":"changed","timezone":2})");
    const auto changedSecret=read(lease,6,Result::Allow);
    assert(!strcmp(initial.json,changedSecret.json));
    assert(!memcmp(initial.revision,changedSecret.revision,32));
    const char* reason=nullptr;
    assert(saveLocalTimezoneTransaction(-12,reason)==SettingsCommit::Committed);
    const auto changedZone=read(lease,7,Result::Allow);
    assert(std::string(changedZone.json)==R"({"name":"Lab","timezone":-12})");
    assert(memcmp(initial.revision,changedZone.revision,32));
    uint32_t seq=7;
    for (const std::string suffix:{"",R"(,"timezone":"private")",R"(,"timezone":null)",
            R"(,"timezone":15)",R"(,"timezone":true)",R"(,"timezone":-13)",R"(,"timezone":2.5)"}) {
        save(R"({"name":"Узел","weblogin":"u","webpass":"p")"+suffix+"}");
        assert(std::string(read(lease,++seq,Result::Allow).json)==R"({"name":"Узел"})");
    }
    std::string escaped;
    for (int i=0;i<96;++i) escaped+="\\\"";
    save("{\"name\":\""+escaped+"\",\"weblogin\":\"u\",\"webpass\":\"p\",\"timezone\":14}");
    assert(std::string(read(lease,++seq,Result::Allow).json)=="{\"name\":\""+escaped+"\",\"timezone\":14}");
    // The file-size limit is independent of the bounded public response.
    boot(first+std::string(4096-first.size(),' '));
    assert(lease.open(100,1000));
    const auto boundary=read(lease,1,Result::Allow);
    assert(!strcmp(boundary.json,initial.json));
    disk.live.bytes+=' ';
    read(lease,2,Result::Unavailable);
    disk.live.bytes.pop_back();
    read(lease,3,Result::Expired,viewer(),Delivery::NonRetained,99);
    assert(lease.open(100,1000));
    disk.failRenameAt=disk.renames+1;
    assert(saveLocalTimezoneTransaction(0,reason)==SettingsCommit::Unknown);
    read(lease,++seq,Result::Unavailable);
    assert(localSettingsGate.recoveryRequired());
    std::puts("SettingsSafe scope, lease, projection, revision and E2 consistency passed");
}
