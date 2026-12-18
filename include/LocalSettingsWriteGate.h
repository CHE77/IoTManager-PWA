#pragma once
#include "RpcSettingsCommit.h"

namespace iotm_rpc {

// A cooperative, single-execution-context guard. This is not a cross-task
// mutex and must not be used by asynchronous callbacks or other CPU cores.
// Keep an unverified write blocked until the next deliberate recovery/boot.
class LocalSettingsWriteGate {
public:
    bool available() const { return state_ == State::Idle; }
    bool recoveryRequired() const { return state_ == State::RecoveryRequired; }

    class Lease {
    public:
        explicit Lease(LocalSettingsWriteGate& gate) : gate_(nullptr) {
            if (gate.available()) {
                gate.state_ = State::Active;
                gate_ = &gate;
            }
        }
        Lease(const Lease&) = delete;
        Lease& operator=(const Lease&) = delete;
        ~Lease() {
            // Unclassified exit after acquisition must fail closed.
            finish(SettingsCommit::Unknown);
        }

        bool acquired() const { return gate_ != nullptr; }

        void finish(SettingsCommit result) {
            if (!gate_) return;
            gate_->state_ = result == SettingsCommit::NotCommitted ||
                                   result == SettingsCommit::Committed
                ? State::Idle : State::RecoveryRequired;
            gate_ = nullptr;
        }

    private:
        LocalSettingsWriteGate* gate_;
    };

    LocalSettingsWriteGate() = default;
    LocalSettingsWriteGate(const LocalSettingsWriteGate&) = delete;
    LocalSettingsWriteGate& operator=(const LocalSettingsWriteGate&) = delete;

private:
    enum class State : uint8_t { Idle, Active, RecoveryRequired };
    State state_ = State::Idle;
};
} // namespace iotm_rpc
