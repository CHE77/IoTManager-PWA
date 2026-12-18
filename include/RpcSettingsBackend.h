#pragma once
#include "RpcRenameTransaction.h"
#include "RpcSettingsCommit.h"
#ifndef IOTM_RPC_LOCAL_SETTINGS_TRANSACTION
#define IOTM_RPC_LOCAL_SETTINGS_TRANSACTION 0
#endif
#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION != 0 && IOTM_RPC_LOCAL_SETTINGS_TRANSACTION != 1
#error "Invalid local settings transaction flag"
#endif

namespace iotm_rpc {
#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 1
// Only called by the existing, explicitly authenticated local WS save handler.
// No network RPC caller. Unknown commit outcome blocks further saves this boot.
SettingsCommit saveLocalSettingsTransaction(const uint8_t* bytes,size_t length,const char*& reason);
// Internal SoftRTC UTC-offset update in the reviewed local transaction mode.
// No network entry point; shares the same cooperative local writer gate.
SettingsCommit saveLocalTimezoneTransaction(int timezone,const char*& reason);
#endif
// Local filesystem adapter, intentionally not connected to a network or UI.
// Requires all settings writers to be excluded by the caller. The caller
// must refresh RAM settings and discovery only after a verified commit.
// Do not use until staging path isolation and recovery are integrated.
class LittleFsNameBackend {
public:
    bool read(NameSnapshot& snapshot);
    NameCommitResult replace(const NameSnapshot& expected, const char* next, size_t n);
};
} // namespace iotm_rpc
