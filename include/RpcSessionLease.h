#pragma once
#include <stdint.h>

namespace iotm_rpc {
// One lease per authenticated principal/device session. This is not an authenticator.
// All arguments must come from a trusted clock or an already authenticated envelope.
class SessionLease {
public:
    enum class Result { Accepted, Closed, Expired, ClockError, InvalidSequence, Replay };
    static constexpr uint32_t maxDurationMs = 60000;

    bool open(uint64_t nowMs, uint32_t durationMs) {
        close();
        if (!durationMs || durationMs > maxDurationMs) return false;
        openedAt_ = lastClock_ = nowMs;
        duration_ = durationMs;
        active_ = true;
        return true;
    }

    void close() {
        active_ = false;
        lastSequence_ = 0;
    }

    // Consume only after verifying authentication and binding to this lease.
    // Gaps are allowed for dropped messages; an old sequence is never reusable.
    Result consume(uint64_t nowMs, uint32_t sequence) {
        if (!active_) return Result::Closed;
        if (nowMs < lastClock_) {
            close();
            return Result::ClockError;
        }
        lastClock_ = nowMs;
        if (nowMs - openedAt_ >= duration_) {
            close();
            return Result::Expired;
        }
        if (!sequence) return Result::InvalidSequence;
        if (sequence <= lastSequence_) return Result::Replay;
        lastSequence_ = sequence;
        return Result::Accepted;
    }

private:
    uint64_t openedAt_ = 0;
    uint64_t lastClock_ = 0;
    uint32_t duration_ = 0;
    uint32_t lastSequence_ = 0;
    bool active_ = false;
};
} // namespace iotm_rpc
