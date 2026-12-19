#pragma once
#include "RpcAccessPolicy.h"
#include <stdint.h>

namespace iotm_rpc {

// Opaque local handles only. A credential revision is neither a password
// nor the remote ACL revision. Change it whenever ownership is reconfigured.
struct OwnerIdentity {
    uint64_t device = 0;
    uint64_t subject = 0;
    uint64_t credentialRevision = 0;

    bool matches(const OwnerIdentity& other) const {
        return device && subject && credentialRevision && device == other.device &&
            subject == other.subject && credentialRevision == other.credentialRevision;
    }
};

enum class LoginSource { None, Web, Remote, LocalOwner };
struct OwnerLogin {
    OwnerIdentity identity;
    uint64_t generation = 0;
    LoginSource source = LoginSource::None;
};

// A trusted device-local adapter must independently resolve the configured
// owner and the live authenticated login. Never derive either from MQTT.
struct LocalOwnerAuthority {
    virtual OwnerIdentity registeredOwner() = 0;
    virtual OwnerLogin currentLogin() = 0;

    Result verify(uint64_t device, OwnerLogin& login) {
        login = currentLogin();
        if (login.source != LoginSource::LocalOwner || !login.generation)
            return Result::Disabled;
        const auto owner = registeredOwner();
        if (!owner.matches(login.identity) || owner.device != device)
            return Result::Unauthorized;
        return Result::Allow;
    }
protected:
    ~LocalOwnerAuthority() = default;
};

} // namespace iotm_rpc
