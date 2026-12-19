#pragma once
#include "RpcRenameTransaction.h"
#include "RpcSettingsCommit.h"
#include "LocalSettingsMode.h"

namespace iotm_rpc {
#if IOTM_RPC_SETTINGS_SELFTEST
void runSettingsSelfTest();
#endif
#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 1
#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
// Run once before normal startup. Do not load ambiguous settings.
bool recoverLocalSettingsAtBoot(bool mounted);
#else
void inspectLocalSettingsRecoveryAtBoot(bool mounted);
#endif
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
