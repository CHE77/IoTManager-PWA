#pragma once
#include "RpcSettingsSnapshot.h"

namespace {
struct TestOwner : iotm_rpc::LocalOwnerAuthority {
    iotm_rpc::OwnerIdentity registered;
    iotm_rpc::OwnerLogin login;
    void (*change)(TestOwner&) = nullptr;
    unsigned countdown = 0;

    explicit TestOwner(uint64_t device) {
        registered.device = device;
        registered.subject = 81;
        registered.credentialRevision = 3;
        login.identity = registered;
        login.generation = 7;
        login.source = iotm_rpc::LoginSource::LocalOwner;
    }
    iotm_rpc::OwnerIdentity registeredOwner() override { return registered; }
    iotm_rpc::OwnerLogin currentLogin() override {
        if (countdown && !--countdown) change(*this);
        return login;
    }
};

// Synthetic local owner action for tests that start with an approved session.
inline iotm_rpc::Result approveRead(iotm_rpc::SettingsReadSession& session, uint32_t duration) {
    iotm_rpc::ReadConsent prompt;
    const auto status = session.prepare(duration,prompt);
    return status == iotm_rpc::Result::Allow ? session.approve(prompt) : status;
}
}
