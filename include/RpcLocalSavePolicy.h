#pragma once
#include <string.h>

namespace iotm_rpc {
// Existing local web authorization, independent of MQTT RPC authority.
// Factory credentials remain compatible with local saves. Empty credentials
// are rejected in this opt-in transaction lab mode.
inline bool localSaveAuthenticated(bool enabled, bool authenticated) {
    return enabled && authenticated;
}
inline const char* localSaveCredentialError(const char* user, const char* pass) {
    if (!user || !*user || !pass || !*pass) return "WEB_AUTH_REQUIRED";
    return nullptr;
}
}
