#pragma once

// Keep the existing opt-in flag and reject unsupported values everywhere
// that needs to distinguish the reviewed local transaction mode.
#ifndef IOTM_RPC_LOCAL_SETTINGS_TRANSACTION
#define IOTM_RPC_LOCAL_SETTINGS_TRANSACTION 0
#endif
#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION != 0 && IOTM_RPC_LOCAL_SETTINGS_TRANSACTION != 1
#error "Invalid local settings transaction flag"
#endif

namespace iotm_rpc {
// Uncoordinated legacy settings persistence and the legacy updater/restore
// sequence are not part of the reviewed local transaction test mode.
constexpr bool legacyUncoordinatedWritesAllowed() {
    return IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 0;
}
} // namespace iotm_rpc
