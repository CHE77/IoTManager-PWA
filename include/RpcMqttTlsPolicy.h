#pragma once
#include <stdint.h>
#include <string.h>

namespace iotm_rpc {
// Local configuration guard, not a TLS implementation or authentication proof.
// The native TLS client must separately validate the broker certificate/name.
inline bool mqttTlsConfigAllowed(const char* host, int port, const char* expectedHost,
                                 uint16_t expectedPort, bool hasCredentials,
                                 bool clockPlausible) {
    return host && *host && expectedHost && *expectedHost &&
           strcmp(host,expectedHost)==0 && port > 0 && port <= 65535 &&
           port == expectedPort && hasCredentials && clockPlausible;
}
}
