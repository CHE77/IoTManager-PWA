#include "LocalSettingsMode.h"
#include <cassert>
#include <cstdio>

using iotm_rpc::legacyUncoordinatedWritesAllowed;

int main() {
#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 1
    static_assert(!legacyUncoordinatedWritesAllowed(), "test mode must deny legacy writes");
    assert(!legacyUncoordinatedWritesAllowed());
    std::puts("transaction mode: legacy settings/update writes denied");
#else
    static_assert(legacyUncoordinatedWritesAllowed(), "default mode must preserve legacy behavior");
    assert(legacyUncoordinatedWritesAllowed());
    std::puts("default mode: legacy behavior preserved");
#endif
}
