// G2 through the real E2 backend. No broker, network, or device credentials.
#include "../../src/RpcSettingsBackend.cpp"
#include "read_consent_fixture.h"
#include <cassert>
#include <cstdio>
#include <type_traits>

using namespace iotm_rpc;
static_assert(!std::is_copy_constructible<SettingsReadSession>::value, "single replay window");

namespace {
ReadState permitted() {
    ReadState s;
    s.deviceTlsVerified = s.clientWssVerified = true;
    s.authenticatedPrivateSession = true;
    s.cleanSession = s.brokerRejectsRetainedRequests = true;
    s.binding.device = s.grant.device = 101;
    s.binding.principal = s.grant.principal = 202;
    s.binding.connection = 303;
    s.binding.session = 404;
    s.grant.revision = 2;
    s.grant.role = ReadRole::Viewer;
    s.grant.settingsSafe = true;
    s.nowMs = 4294967290ULL;
    return s;
}

struct Authority : ReadAuthority {
    TestOwner owner{101};
    ReadState state = permitted();
    ReadState after;
    bool changeAfterRead = false;
    ReadState current() override {
        const auto sample = state;
        if (changeAfterRead) {
            state = after;
            changeAfterRead = false;
        }
        return sample;
    }
};

struct Fixture {
    Authority authority;
    SettingsReadSession session{authority,authority.owner};
    ReadRequest request;
    Fixture() {
        request.binding = authority.state.binding;
        request.operation = Operation::ReadSettingsSafe;
        request.delivery = Delivery::NonRetained;
        request.sequence = 1;
        request.validEnvelope = true;
    }
    void check(Result expected, bool storage = false) {
        SettingsSafe output;
        memset(output.json,1,sizeof(output.json));
        memset(output.revision,1,sizeof(output.revision));
        output.length = 42;
        const auto before = disk;
        assert(session.read(request,output) == expected);
        assert((disk.opens > before.opens) == storage);
        if (!storage) assert(disk.lookups == before.lookups);
        assert(disk.mutations == before.mutations && disk.publications == before.publications);
        if (expected == Result::Allow) {
            assert(!strcmp(output.json,R"({"name":"Lab","timezone":2})"));
            assert(output.length == strlen(output.json));
        } else {
            assert(!output.length);
            for (auto b : output.json) assert(!b);
            for (auto b : output.revision) assert(!b);
        }
    }
};

void checkAdmission() {
    Fixture f;
    auto& s = f.authority.state;
    f.check(Result::Expired);
    s = ReadState{};
    assert(approveRead(f.session,100) == Result::Unauthorized);
    for (auto field : {&ReadState::deviceTlsVerified,
                       &ReadState::clientWssVerified,&ReadState::authenticatedPrivateSession,
                       &ReadState::cleanSession,&ReadState::brokerRejectsRetainedRequests}) {
        s = permitted();
        s.*field = false;
        assert(approveRead(f.session,100) == Result::Unauthorized);
    }
    for (auto field : {&ReadBinding::device,&ReadBinding::principal,
                       &ReadBinding::connection,&ReadBinding::session}) {
        s = permitted();
        s.binding.*field = 0;
        if (!s.binding.device) s.grant.device = 0;
        if (!s.binding.principal) s.grant.principal = 0;
        assert(approveRead(f.session,100) == Result::Unauthorized);
    }
    for (auto field : {&ReadGrant::device,&ReadGrant::principal,&ReadGrant::revision}) {
        s = permitted();
        s.grant.*field = 0;
        assert(approveRead(f.session,100) == Result::Unauthorized);
    }
    for (auto role : {ReadRole::None,static_cast<ReadRole>(99)}) {
        s = permitted();
        s.grant.role = role;
        assert(approveRead(f.session,100) == Result::Unauthorized);
    }
    for (auto role : {ReadRole::Viewer,ReadRole::Operator,ReadRole::Admin}) {
        s = permitted();
        s.grant.role = role;
        s.grant.settingsSafe = false;
        assert(approveRead(f.session,100) == Result::Unauthorized);
        s.grant.settingsSafe = true;
        Fixture allowed;
        allowed.authority.state = s;
        assert(approveRead(allowed.session,100) == Result::Allow);
        allowed.check(Result::Allow,true);
    }
    assert(approveRead(f.session,0) == Result::InvalidRequest);
    assert(approveRead(f.session,60001) == Result::InvalidRequest);
    f.check(Result::Expired);
}

void checkConsent() {
    Fixture f;
    ReadConsent prompt;
    auto& s = f.authority.state;
    assert(f.session.approve(prompt) == Result::Expired);
    assert(f.session.prepare(100,prompt) == Result::Allow);
    assert(prompt.binding.matches(s.binding) && prompt.ownerLogin == f.authority.owner.login.generation);
    assert(prompt.grantRevision == s.grant.revision && prompt.role == ReadRole::Viewer);
    assert(prompt.durationMs == 100);
    assert(f.session.checkBinding(s.binding) == Result::Disabled);
    f.check(Result::Disabled);
    s.nowMs += 99;
    assert(f.session.approve(prompt) == Result::Allow);
    assert(f.session.approve(prompt) == Result::Replay);
    assert(f.session.prepare(60000,prompt) == Result::Replay);
    assert(!prompt.binding.session && !prompt.durationMs);
    f.check(Result::Allow,true);
    ++s.nowMs;
    f.check(Result::Expired);
    assert(f.session.prepare(100,prompt) == Result::Replay);
    ++s.binding.session;
    assert(f.session.prepare(100,prompt) == Result::Allow);
    f.session.close(); // denial
    assert(f.session.approve(prompt) == Result::Expired);
    assert(f.session.prepare(100,prompt) == Result::Replay);
    ++s.binding.session;
    assert(f.session.prepare(100,prompt) == Result::Allow);
    s.nowMs += 100;
    assert(f.session.approve(prompt) == Result::Expired);
    ++s.binding.session;
    assert(f.session.prepare(100,prompt) == Result::Allow);
    --s.nowMs;
    assert(f.session.approve(prompt) == Result::Expired);
    ++s.binding.session;
    assert(f.session.prepare(100,prompt) == Result::Allow);
    ++f.authority.owner.login.generation;
    assert(f.session.approve(prompt) == Result::Unauthorized);
    ++s.binding.session;
    assert(f.session.prepare(100,prompt) == Result::Allow);
    ++s.grant.revision;
    assert(f.session.approve(prompt) == Result::Unauthorized);
    ++s.binding.session;
    f.authority.owner.login.generation = 0;
    assert(f.session.prepare(100,prompt) == Result::Disabled);
    ++f.authority.owner.login.generation;
    ++f.authority.owner.login.identity.device;
    assert(f.session.prepare(100,prompt) == Result::Unauthorized);
    f.check(Result::Expired);
}

void alteredPrompt(void (*change)(ReadConsent&)) {
    Fixture f;
    ReadConsent prompt;
    assert(f.session.prepare(100,prompt) == Result::Allow);
    auto altered = prompt;
    change(altered);
    assert(f.session.approve(altered) == Result::Unauthorized);
    assert(f.session.approve(prompt) == Result::Expired);
    f.check(Result::Expired);
}

void checkRequests() {
    Fixture f;
    assert(approveRead(f.session,60000) == Result::Allow);
    const auto good = f.request;
    for (auto field : {&ReadBinding::device,&ReadBinding::principal,
                       &ReadBinding::connection,&ReadBinding::session}) {
        f.request = good;
        ++(f.request.binding.*field);
        f.check(Result::Unauthorized);
    }
    f.request = good;
    f.request.operation = Operation::Rename;
    f.check(Result::Unsupported);
    f.request = good;
    f.request.validEnvelope = false;
    f.check(Result::InvalidRequest);
    f.request = good;
    for (auto delivery : {Delivery::Unknown,Delivery::Retained}) {
        f.request.delivery = delivery;
        f.check(Result::InvalidRequest);
    }
    f.request = good;
    f.authority.state.nowMs += 10;
    f.check(Result::Allow,true);
    f.check(Result::Replay);
    ++f.request.sequence;
    {
        LocalSettingsWriteGate::Lease writer(localSettingsGate);
        assert(writer.acquired());
        f.check(Result::Busy);
        writer.finish(SettingsCommit::NotCommitted);
    }
    f.check(Result::Replay);
    f.session.close();
    f.check(Result::Expired);
    assert(approveRead(f.session,100) == Result::Replay);
    --f.authority.state.binding.session;
    assert(approveRead(f.session,100) == Result::Replay);
    f.authority.state.binding.session += 2;
    assert(approveRead(f.session,100) == Result::Allow);
    f.check(Result::Unauthorized);
    f.request.binding = f.authority.state.binding;
    f.request.sequence = 1;
    f.check(Result::Allow,true);
}

void checkOwnerChange(void (*change)(TestOwner&),Result expected) {
    for (unsigned sample : {1u,2u}) {
        Fixture f;
        assert(approveRead(f.session,100) == Result::Allow);
        auto& owner = f.authority.owner;
        owner.change = change;
        owner.countdown = sample;
        f.check(expected,sample == 2);
        owner = TestOwner(101);
        f.check(Result::Expired);
        assert(approveRead(f.session,100) == Result::Replay);
    }
}

void checkOwner() {
    for (auto source : {LoginSource::None,LoginSource::Web,LoginSource::Remote,
                        static_cast<LoginSource>(99)}) {
        Fixture f;
        f.authority.owner.login.source = source;
        f.authority.state.grant.role = ReadRole::Admin;
        assert(approveRead(f.session,100) == Result::Disabled);
        f.check(Result::Expired);
    }
    for (auto field : {&OwnerIdentity::device,&OwnerIdentity::subject,
                       &OwnerIdentity::credentialRevision}) {
        Fixture f;
        auto& owner = f.authority.owner;
        ++(owner.registered.*field);
        assert(approveRead(f.session,100) == Result::Unauthorized);
        owner.registered.*field = owner.login.identity.*field = 0;
        assert(approveRead(f.session,100) == Result::Unauthorized);
    }
    checkOwnerChange([](TestOwner& o){ o.login.generation = 0; },Result::Disabled);
    checkOwnerChange([](TestOwner& o){ o.login.source = LoginSource::Web; },Result::Disabled);
    checkOwnerChange([](TestOwner& o){ ++o.login.generation; },Result::Unauthorized);
    checkOwnerChange([](TestOwner& o){ ++o.login.identity.device; },Result::Unauthorized);
    checkOwnerChange([](TestOwner& o){ ++o.registered.credentialRevision; },Result::Unauthorized);
    checkOwnerChange([](TestOwner& o){
        ++o.registered.subject;
        o.login.identity = o.registered;
    },Result::Unauthorized);
    checkOwnerChange([](TestOwner& o){
        ++o.registered.credentialRevision;
        o.login.identity = o.registered;
    },Result::Unauthorized);
}

void checkRevocation(void (*change)(ReadState&),Result expected) {
    for (bool during : {false,true}) {
        Fixture f;
        assert(approveRead(f.session,100) == Result::Allow);
        auto& a = f.authority;
        a.after = a.state;
        change(a.after);
        if (during) a.changeAfterRead = true;
        else a.state = a.after;
        f.check(expected,during);
        a.state = permitted();
        ++f.request.sequence;
        f.check(Result::Expired);
        assert(approveRead(f.session,100) == Result::Replay);
    }
}
}

int main() {
    disk = Disk{};
    disk.live.bytes = R"({"name":"Lab","timezone":2,"weblogin":"u","webpass":"dummy"})";
    disk.stage.missing = disk.next.missing = disk.decision.missing = true;
    assert(recoverLocalSettingsAtBoot(true));
    checkAdmission();
    checkConsent();
    checkOwner();
    alteredPrompt([](ReadConsent& p){ ++p.owner.subject; });
    alteredPrompt([](ReadConsent& p){ ++p.owner.credentialRevision; });
    alteredPrompt([](ReadConsent& p){ ++p.binding.device; });
    alteredPrompt([](ReadConsent& p){ ++p.binding.principal; });
    alteredPrompt([](ReadConsent& p){ ++p.binding.connection; });
    alteredPrompt([](ReadConsent& p){ ++p.binding.session; });
    alteredPrompt([](ReadConsent& p){ ++p.ownerLogin; });
    alteredPrompt([](ReadConsent& p){ ++p.grantRevision; });
    alteredPrompt([](ReadConsent& p){ p.role = ReadRole::Admin; });
    alteredPrompt([](ReadConsent& p){ ++p.durationMs; });
    checkRequests();
    checkRevocation([](ReadState& s){ s.deviceTlsVerified = false; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ s.clientWssVerified = false; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ s.authenticatedPrivateSession = false; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ s.cleanSession = false; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ s.brokerRejectsRetainedRequests = false; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ ++s.binding.connection; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ ++s.binding.session; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ ++s.binding.device; ++s.grant.device; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ ++s.binding.principal; ++s.grant.principal; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ ++s.grant.device; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ ++s.grant.principal; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ ++s.grant.revision; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ s.grant.role = ReadRole::Admin; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ s.grant.settingsSafe = false; },Result::Unauthorized);
    checkRevocation([](ReadState& s){ s.nowMs += 100; },Result::Expired);
    checkRevocation([](ReadState& s){ --s.nowMs; },Result::Expired);
    std::puts("SettingsSafe session binding, ACL, expiry and in-flight revocation passed");
}
