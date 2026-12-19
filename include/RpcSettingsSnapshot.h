#pragma once
#include "LocalSettingsMode.h"

#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
#include "RpcAccessPolicy.h"
#include "RpcSessionLease.h"
#include <stddef.h>
#include <stdint.h>

namespace iotm_rpc {

// Internal read contract only. No topic, request parser or network entry point.
// The caller must verify origin, channel, device, principal and lease binding.
// Unknown delivery metadata (including an unavailable retain bit) fails closed.
enum class Delivery { Unknown, Retained, NonRetained };

struct SettingsSafe {
    // 96 UTF-8 name bytes, at most doubled by JSON escaping, plus keys and offset.
    char json[224] = {};
    size_t length = 0;
    uint8_t revision[32] = {}; // SHA-256 of json[0..length), never the private file
};

// Internal, nonzero handles issued by the trusted adapter. Never decode these
// from MQTT fields. device identifies the exact profile, prefix and chip ID.
struct ReadBinding {
    uint64_t device = 0;
    uint64_t principal = 0;
    uint64_t connection = 0;
    uint64_t session = 0; // strictly increasing local authentication generation

    bool matches(const ReadBinding& other) const {
        return device && principal && connection && session &&
            device == other.device && principal == other.principal &&
            connection == other.connection && session == other.session;
    }
};

enum class ReadRole { None, Viewer, Operator, Admin };
struct ReadGrant {
    uint64_t device = 0;
    uint64_t principal = 0;
    uint64_t revision = 0;
    ReadRole role = ReadRole::None;
    bool settingsSafe = false;
};

// Evidence from a trusted local owner interface, never from the remote peer.
// Invalidate the login generation on logout, credential changes or reconnect.
struct LocalOwner {
    uint64_t device = 0;
    uint64_t login = 0;
    bool verifiedLocalOwner = false;
};

// Local-only prompt for ReadSettingsSafe. Not a bearer credential or wire type.
struct ReadConsent {
    ReadBinding binding;
    uint64_t ownerLogin = 0;
    uint64_t grantRevision = 0;
    ReadRole role = ReadRole::None;
    uint32_t durationMs = 0;
};

struct ReadState {
    ReadBinding binding;
    ReadGrant grant;
    LocalOwner owner;
    uint64_t nowMs = 0;
    bool deviceTlsVerified = false;
    bool clientWssVerified = false;
    bool authenticatedPrivateSession = false;
    // A clear RETAIN bit alone says nothing about the original publisher.
    bool cleanSession = false;
    bool brokerRejectsRetainedRequests = false;
};

struct ReadRequest {
    ReadBinding binding;
    Operation operation = Operation::Unknown;
    Delivery delivery = Delivery::Unknown;
    uint32_t sequence = 0;
    bool validEnvelope = false;
};

// A single device-local owner samples current authorization before and after
// storage access. No network implementation is enabled. Calls are serialized.
struct ReadAuthority {
    virtual ReadState current() = 0;
protected:
    ~ReadAuthority() = default;
};

class SettingsReadSession {
public:
    explicit SettingsReadSession(ReadAuthority& authority) : authority_(authority) {}
    SettingsReadSession(const SettingsReadSession&) = delete;
    SettingsReadSession& operator=(const SettingsReadSession&) = delete;
    // Local adapter only. The deadline starts before displaying the prompt.
    Result prepare(uint32_t durationMs, ReadConsent& prompt);
    Result approve(const ReadConsent& displayed);
    void close();
    Result checkBinding(const ReadBinding& binding);
    Result read(const ReadRequest& request, SettingsSafe& output);

private:
    Result recheck(const ReadState& state);
    ReadAuthority& authority_;
    SessionLease lease_;
    ReadConsent consent_;
    bool approved_ = false;
};

} // namespace iotm_rpc
#endif
