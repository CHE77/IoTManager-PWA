#pragma once

namespace iotm_rpc {
enum class Operation { Capabilities, Rename, Unknown };
enum class Result { Allow, Disabled, Unauthorized, InvalidRequest, Expired,
                    Replay, RevisionConflict, Unsupported, Busy };

// Internal evidence only: never populate from untrusted request JSON.
// The transport/authentication layer must verify each field independently.
struct Context {
    bool localOptIn = false;
    bool authenticated = false;
    bool privateChannel = false;
    bool deviceAndPrincipalBound = false;
    bool readScope = false;
    bool adminScope = false;
    bool validEnvelope = false;
    bool liveLease = false;
    bool freshRequest = false;
    bool revisionMatches = false;
    bool writerReady = false;
    bool writerBusy = false;
};

inline Result authorize(Operation op, const Context& c) {
    if (!c.localOptIn) return Result::Disabled;
    if (!c.authenticated || !c.privateChannel || !c.deviceAndPrincipalBound)
        return Result::Unauthorized;
    if (!c.validEnvelope) return Result::InvalidRequest;
    if (!c.liveLease) return Result::Expired;
    if (!c.freshRequest) return Result::Replay;
    switch (op) {
        case Operation::Capabilities:
            return c.readScope || c.adminScope ? Result::Allow : Result::Unauthorized;
        case Operation::Rename:
            if (!c.adminScope) return Result::Unauthorized;
            if (!c.writerReady) return Result::Unsupported;
            if (c.writerBusy) return Result::Busy;
            if (!c.revisionMatches) return Result::RevisionConflict;
            return Result::Allow;
        default:
            return Result::Unsupported;
    }
}
} // namespace iotm_rpc
