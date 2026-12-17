#pragma once
#include <string.h>

namespace iotm_rpc {
// Current credentials may be factory defaults, but a save must originate
// from an authenticated web session. The candidate must leave auth enabled
// and replace the factory pair. No MQTT authority is granted here.
inline bool localSaveAuthenticated(bool enabled, bool authenticated) {
    return enabled && authenticated;
}
inline const char* localSaveCredentialError(const char* user, const char* pass) {
    if (!user || !*user || !pass || !*pass) return "WEB_AUTH_REQUIRED";
    if (!strcmp(user,"admin") && !strcmp(pass,"admin")) return "CHANGE_DEFAULT_PASSWORD";
    return nullptr;
}
}
