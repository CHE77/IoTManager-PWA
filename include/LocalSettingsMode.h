#pragma once

// Keep the existing opt-in flag and reject unsupported values everywhere
// that needs to distinguish the reviewed local transaction mode.
#ifndef IOTM_RPC_LOCAL_SETTINGS_TRANSACTION
#define IOTM_RPC_LOCAL_SETTINGS_TRANSACTION 0
#endif
#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION != 0 && IOTM_RPC_LOCAL_SETTINGS_TRANSACTION != 1
#error "Invalid local settings transaction flag"
#endif

// Recovery writes at boot and reserves extra flash. Keep it separately opt-in.
#ifndef IOTM_RPC_LOCAL_SETTINGS_RECOVERY
#define IOTM_RPC_LOCAL_SETTINGS_RECOVERY 0
#endif
#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY != 0 && IOTM_RPC_LOCAL_SETTINGS_RECOVERY != 1
#error "Invalid local settings recovery flag"
#endif
#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY && !IOTM_RPC_LOCAL_SETTINGS_TRANSACTION
#error "Local settings recovery requires the reviewed local transaction profile"
#endif

#ifndef IOTM_RPC_SETTINGS_SELFTEST
#define IOTM_RPC_SETTINGS_SELFTEST 0
#endif
#if IOTM_RPC_SETTINGS_SELFTEST != 0 && IOTM_RPC_SETTINGS_SELFTEST != 1
#error "Invalid settings self-test flag"
#endif
#if IOTM_RPC_SETTINGS_SELFTEST
#if !IOTM_RPC_LOCAL_SETTINGS_RECOVERY || IOTM_RPC_KEY_PROOF != 1
#error "Settings self-test requires the reviewed E2 and key proof profile"
#endif
#if IOTM_RPC_LOCAL_ENROLLMENT || IOTM_RPC_STORAGE_FIXTURE
#error "Settings self-test conflicts with storage maintenance"
#endif
#endif

namespace iotm_rpc {
// Uncoordinated legacy settings persistence and the legacy updater/restore
// sequence are not part of the reviewed local transaction test mode.
constexpr bool legacyUncoordinatedWritesAllowed() {
    return IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 0;
}
} // namespace iotm_rpc
