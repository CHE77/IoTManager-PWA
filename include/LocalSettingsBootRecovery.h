#pragma once
#include <stdint.h>

namespace iotm_rpc {

// A structural read-only check, not a proof of filesystem durability,
// configuration validity, or which write completed before a reboot.
enum class LocalSettingsSnapshot : uint8_t {
    NotFound, JsonObject, Rejected, Unchecked
};
enum class LocalSettingsRecovery : uint8_t {
    NotChecked, Ready, FilesystemUnavailable, LiveReviewRequired,
    StageReviewRequired
};

constexpr LocalSettingsRecovery classifyLocalSettingsRecovery(
    bool mounted, LocalSettingsSnapshot live, LocalSettingsSnapshot stage) {
    return !mounted ? LocalSettingsRecovery::FilesystemUnavailable :
        live != LocalSettingsSnapshot::JsonObject ?
            LocalSettingsRecovery::LiveReviewRequired :
        stage != LocalSettingsSnapshot::NotFound ?
            LocalSettingsRecovery::StageReviewRequired :
            LocalSettingsRecovery::Ready;
}

// Record once, before servicing local persistence operations. A later
// observation must not accidentally unblock this boot. The separate
// runtime writer gate still handles uncertain transaction outcomes.
class LocalSettingsBootRecovery {
public:
    bool checked() const { return state_ != LocalSettingsRecovery::NotChecked; }
    bool writesAllowed() const { return state_ == LocalSettingsRecovery::Ready; }
    LocalSettingsRecovery state() const { return state_; }

    void observe(bool mounted, LocalSettingsSnapshot live,
                 LocalSettingsSnapshot stage) {
        if (!checked())
            state_ = classifyLocalSettingsRecovery(mounted,live,stage);
    }

private:
    LocalSettingsRecovery state_ = LocalSettingsRecovery::NotChecked;
};

} // namespace iotm_rpc
