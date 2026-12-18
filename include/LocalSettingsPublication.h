#pragma once
#include "RpcSettingsCommit.h"

namespace iotm_rpc {
// Caller owns the cooperative local writer lease and has prepared both
// durable bytes and the RAM candidate. Publish must be non-failing; it is
// invoked only after a verified commit (or exact verified no-op).
// This helper does not interpret configuration data or authorize callers.
template<class Backend, class Publish>
SettingsCommit persistPreparedLocalSettings(Backend& b, const uint8_t* data,
                                            size_t n, bool skipIdentical,
                                            Publish publish) {
    if (!data || !n || n > 4096 || !b.liveExists() || b.stageExists())
        return SettingsCommit::NotCommitted;
    if (skipIdentical && b.liveMatches(data,n)) {
        publish(false);
        return SettingsCommit::Committed;
    }
    const auto result = commitSettings(b,data,n);
    if (result == SettingsCommit::Committed) publish(true);
    return result;
}
} // namespace iotm_rpc
