#pragma once
#include "LocalSettingsMode.h"

#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
#include "RpcAccessPolicy.h"
#include "RpcSessionLease.h"
#include "RpcSessionKeys.h"
#include "RpcSettingsOwner.h"
#include <stddef.h>
#include <stdint.h>

namespace iotm_rpc {

// Internal read contract only. No topic, request parser or network entry point.
// The caller must verify origin, channel, device, principal and lease binding.
// Unknown delivery metadata (including an unavailable retain bit) fails closed.
enum class Delivery { Unknown, Retained, NonRetained };

// Shared bounded storage for one explicitly authorized public projection.
struct SettingsSafe {
    // 96 UTF-8 name bytes, at most doubled by JSON escaping, plus keys and offset.
    char json[224] = {};
    size_t length = 0;
    uint8_t revision[32] = {}; // SHA-256 of json[0..length), never the private file
};

// Sizes of one coherent generation. The provider must not combine samples
// from different generations. No path or document contents cross this API.
struct ConfigIndex {
    uint32_t generation = 0;
    uint32_t items = 0, widgets = 0, config = 0, layout = 0, scenario = 0;
    static constexpr uint32_t documentLimit = 512u * 1024u;
    static constexpr uint32_t totalLimit = 2u * 1024u * 1024u;
    bool valid() const {
        return generation && items >= 2 && widgets >= 2 && config >= 2 && layout >= 2 &&
            items <= documentLimit && widgets <= documentLimit && config <= documentLimit &&
            layout <= documentLimit && scenario <= documentLimit &&
            items + widgets + config + layout + scenario <= totalLimit;
    }
};

// Page zero returns counts. Then items followed by widgets, one per page.
struct PageCounts {
    static constexpr uint16_t limit = 128;
    uint32_t generation = 0;
    uint16_t items = 0, widgets = 0;
};

struct CatalogPage : PageCounts {
    char id[41] = {};    // item.id or widget.name
    char kind[41] = {};  // item.subtype or widget.widget
    char type[17] = {};  // item.type
};

// Dedicated projection. A provider must strip the exact device root and
// validate the local topic before returning its final segment.
struct BindingPage : PageCounts {
    char id[46] = {};    // item ID, or local layout ID including optional -date
    char subtype[41] = {};
    char name[41] = {};  // template name, nil for hidden items
    char widget[41] = {};
    char tab[49] = {};
    bool date = false;   // non-bar chart requiring its companion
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
    bool configIndex = false;
    bool catalog = false;
    bool bindings = false;
    Operation operation() const {
        if (settingsSafe + configIndex + catalog + bindings != 1) return Operation::Unknown;
        if (bindings) return Operation::ReadBindings;
        if (catalog) return Operation::ReadCatalog;
        return configIndex ? Operation::ReadConfigIndex : Operation::ReadSettingsSafe;
    }
};

namespace settings_channel {
// Trusted handoff only. One fresh authenticated session, two dedicated
// direction keys, one writer per direction. Never populate from a packet.
struct Material {
    ReadBinding binding;
    session_keys::Keys keys;
    uint8_t context[8] = {};
    Material() = default;
    Material(const Material&) = delete;
    Material& operator=(const Material&) = delete;
    ~Material() { clear(); }
    void clear() {
        session_keys::clear(&keys,sizeof(keys));
        binding = ReadBinding{};
        session_keys::clear(context,sizeof(context));
    }
};
} // namespace settings_channel

// Local-only prompt for one projection. Not a bearer credential or wire type.
struct ReadConsent {
    Operation operation = Operation::Unknown;
    ReadBinding binding;
    OwnerIdentity owner;
    uint64_t ownerLogin = 0;
    uint64_t grantRevision = 0;
    ReadRole role = ReadRole::None;
    uint32_t durationMs = 0;
};

struct ReadState {
    ReadBinding binding;
    ReadGrant grant;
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
    uint32_t generation = 0;
    uint16_t page = 0;
    bool validEnvelope = false;
};

// A single device-local owner samples current authorization before and after
// storage access. No network implementation is enabled. Calls are serialized.
struct ReadAuthority {
    virtual ReadState current() = 0;
    virtual bool measureConfig(ConfigIndex&) { return false; }
    virtual bool catalogPage(uint16_t, CatalogPage&) { return false; }
    virtual bool bindingPage(uint16_t, BindingPage&) { return false; }
protected:
    ~ReadAuthority() = default;
};

#if IOTM_RPC_SETTINGS_SELFTEST
// Dedicated RAM workspace. Diagnostic sessions never consult live settings.
struct SettingsDiagnosticInput {
    uint8_t bytes[4096];
};
#endif

class SettingsReadSession {
public:
    SettingsReadSession(ReadAuthority& authority, LocalOwnerAuthority& local)
        : authority_(authority), local_(local) {}
#if IOTM_RPC_SETTINGS_SELFTEST
    SettingsReadSession(ReadAuthority& authority, LocalOwnerAuthority& local,
                        SettingsDiagnosticInput& input)
        : authority_(authority), local_(local), diagnostic_(&input) {}
#endif
    SettingsReadSession(const SettingsReadSession&) = delete;
    SettingsReadSession& operator=(const SettingsReadSession&) = delete;
    // Local adapter only. The deadline starts before displaying the prompt.
    Result prepare(uint32_t durationMs, ReadConsent& prompt);
    Result approve(const ReadConsent& displayed);
    // Consumes and wipes the handoff even on rejection. No key replacement.
    Result install(settings_channel::Material& handoff);
    const settings_channel::Material& material() const { return material_; }
    void tick();
    void close();
    Result checkBinding(const ReadBinding& binding);
    Result read(const ReadRequest& request, SettingsSafe& output);

private:
    Result recheck(const ReadState& state);
    ReadAuthority& authority_;
    LocalOwnerAuthority& local_;
#if IOTM_RPC_SETTINGS_SELFTEST
    SettingsDiagnosticInput* const diagnostic_ = nullptr;
#endif
    SessionLease lease_;
    ReadConsent consent_;
    settings_channel::Material material_;
    bool approved_ = false;
};

} // namespace iotm_rpc
#endif
