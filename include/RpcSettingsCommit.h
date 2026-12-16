#pragma once
#include <stddef.h>
#include <stdint.h>

namespace iotm_rpc {
enum class SettingsCommit { NotCommitted, Unknown, Committed };
// Fixed settings backend; caller must hold an exclusive writer lock.
// Never delete the live file. A failed rename is conservatively unknown.
template<class Backend>
SettingsCommit commitSettings(Backend& b, const uint8_t* data, size_t n) {
    if (!data || !n || n > 4096 || !b.liveExists() || b.stageExists())
        return SettingsCommit::NotCommitted;
    if (!b.stage(data,n) || !b.stageMatches(data,n)) {
        b.discardStage();
        return SettingsCommit::NotCommitted;
    }
    if (!b.promote()) return SettingsCommit::Unknown;
    return b.liveMatches(data,n) ? SettingsCommit::Committed : SettingsCommit::Unknown;
}
} // namespace iotm_rpc
