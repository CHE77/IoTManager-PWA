#include "RpcSettingsBackend.h"
#include "RpcSettingsCommit.h"
#include "LocalSettingsWriteGate.h"
#include "LocalSettingsPublication.h"
#include "RpcLocalSavePolicy.h"
#include "EspFileSystem.h"
#include <ArduinoJson.h>
#include <utility>
#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 1
#include "LocalSettingsBootRecovery.h"
#include "LocalSettingsLittleFs.h"
#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
#include "LocalSettingsRecovery.h"
#include "RpcSettingsSnapshot.h"
#include <memory>
#include <new>
#ifdef ESP8266
#include <bearssl/bearssl.h>
#else
#include <mbedtls/sha256.h>
#endif
#endif
#if !USE_LITTLEFS || !defined(STANDARD_WEB_SERVER) || !defined(STANDARD_WEB_SOCKETS) || defined(ASYNC_WEB_SERVER) || defined(ASYNC_WEB_SOCKETS) || !((defined(ESP8266) && defined(esp8266_4mb)) || (defined(ESP32) && defined(esp32_4mb)))
#error "Local transaction lab mode requires reviewed LittleFS and standard web profiles"
#endif
#endif

namespace iotm_rpc {
#if USE_LITTLEFS && ((defined(ESP8266) && defined(esp8266_4mb)) || (defined(ESP32) && defined(esp32_4mb)))
namespace {
constexpr char livePath[] = "/settings.json";
constexpr char stagePath[] = "/.rpc-settings.tmp";
constexpr size_t maxSettings = 4096;
constexpr size_t documentCapacity = 8192;

bool loadSettings(DynamicJsonDocument& doc) {
    auto f = FileFS.open(livePath, FILE_READ);
    if (!f) return false;
    const size_t n = f.size();
    if (!n || n > maxSettings || doc.capacity() < documentCapacity) {
        f.close(); return false;
    }
    const auto err = deserializeJson(doc, f);
    f.close();
    return !err && !doc.overflowed() && doc.is<JsonObject>();
}

bool extractName(const DynamicJsonDocument& doc, NameSnapshot& snapshot) {
    const char* p = doc["name"].as<const char*>();
    if (!p) return false;
    const size_t n = strlen(p);
    if (n > 96) return false;
    snapshot.size = n;
    memcpy(snapshot.value,p,n+1);
    return true;
}

bool fileMatches(const char* path, const uint8_t* data, size_t n) {
    auto f = FileFS.open(path, FILE_READ);
    if (!f) return false;
    if (f.size() != n) { f.close(); return false; }
    uint8_t chunk[128];
    bool ok = true;
    for (size_t pos=0; pos<n;) {
        const size_t count = n-pos < sizeof(chunk) ? n-pos : sizeof(chunk);
        if (f.read(chunk,count) != count || memcmp(chunk,data+pos,count)) {
            ok = false; break;
        }
        pos += count;
    }
    f.close();
    volatile uint8_t* wipe = chunk;
    for (size_t i=0; i<sizeof(chunk); ++i) wipe[i]=0;
    return ok;
}

struct FixedPaths {
#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 1
    bool createdStage = false;
    bool liveExists() { return local_fs::lookup(livePath) == local_fs::Presence::Regular; }
    bool stageExists() { return local_fs::lookup(stagePath) != local_fs::Presence::Missing; }
    bool stage(const uint8_t* data, size_t n) {
        // commitSettings checks stageExists immediately before this exclusive open.
        return local_fs::createStage(stagePath,data,n,createdStage);
    }
    void discardStage() {
        // commitSettings also calls this on open failure. Never remove an orphan.
        if (createdStage) FileFS.remove(stagePath);
    }
#else
    bool liveExists() { return FileFS.exists(livePath); }
    bool stageExists() { return FileFS.exists(stagePath); }
    bool stage(const uint8_t* data, size_t n) {
        auto f = FileFS.open(stagePath, FILE_WRITE);
        if (!f) return false;
        const bool ok = f.write(data,n)==n;
        f.flush();
        f.close();
        return ok;
    }
    void discardStage() { FileFS.remove(stagePath); }
#endif
    bool stageMatches(const uint8_t* p,size_t n) { return fileMatches(stagePath,p,n); }
    bool liveMatches(const uint8_t* p,size_t n) { return fileMatches(livePath,p,n); }
    bool promote() { return FileFS.rename(stagePath,livePath); }
};
} // namespace

#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 1
namespace {
// Only the reviewed cooperative local save paths use this gate.
// It is not a cross-task or cross-core lock.
LocalSettingsWriteGate localSettingsGate;
#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
recovery::Digest activeDigest;
bool recoveryChecked = false, recoveryReady = false, recoveryCanStart = false;
bool localWritesAllowed() { return recoveryReady; }
#else
LocalSettingsBootRecovery localSettingsBootRecovery;
bool localWritesAllowed() { return localSettingsBootRecovery.writesAllowed(); }
#endif

// Do not rely on Stream::available() for EOF. A failed read before
// the declared end must stay visible even if the parser stops early.
struct SettingsReader {
    fs::File& file;
    size_t remaining;
    bool failed;

    int read() {
        if (!remaining || failed) return -1;
        const int c = file.read();
        if (c < 0) failed = true;
        else --remaining;
        return c;
    }
};

template<class Input>
LocalSettingsSnapshot parseSettings(Input& input, DynamicJsonDocument& doc) {
    using Snapshot = LocalSettingsSnapshot;
    doc.clear();
    const auto err = deserializeJson(doc,input);
    bool object = !err && doc.is<JsonObject>();
    while (object && input.remaining && !input.failed) {
        const int c = input.read();
        if (c != ' ' && c != '\t' && c != '\r' && c != '\n') object = false;
    }
    if (input.failed || doc.overflowed() || err == DeserializationError::NoMemory)
        return Snapshot::Unchecked;
    if (!object) return Snapshot::Rejected;
    if (input.remaining) return Snapshot::Unchecked;

    // Same minimum as an authenticated opt-in save. Do not infer credentials
    // from the legacy loader's defaults or require MQTT or timezone fields.
    const char* name = doc["name"].as<const char*>();
    if (!name || !validDeviceName(name,strlen(name)) ||
        localSaveCredentialError(doc["weblogin"].as<const char*>(),
                                 doc["webpass"].as<const char*>()))
        return Snapshot::Rejected;
    return Snapshot::JsonObject;
}

LocalSettingsSnapshot inspectSettingsSnapshot(const char* path, DynamicJsonDocument& doc) {
    using Snapshot = LocalSettingsSnapshot;
    const auto found = local_fs::lookup(path);
    if (found == local_fs::Presence::Missing) return Snapshot::NotFound;
    if (found != local_fs::Presence::Regular || doc.capacity() < documentCapacity)
        return Snapshot::Unchecked;
    auto f = FileFS.open(path,FILE_READ);
    if (!f) return Snapshot::Unchecked;
    const size_t n = f.size();
    if (!n || n > maxSettings) {
        f.close();
        return Snapshot::Rejected;
    }
    SettingsReader input{f,n,false};
    const auto result = parseSettings(input,doc);
    const bool complete = f.position() == n && f.size() == n;
    f.close();
    return result == Snapshot::JsonObject && !complete ? Snapshot::Unchecked : result;
}

#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
struct RecoveryStore {
    using Path = recovery::Path;
    using Read = recovery::Read;
    static const char* path(Path p) {
        return p == Path::Live ? livePath : p == Path::Next ?
            "/.rpc-settings.next" : "/.rpc-settings.commit";
    }
    bool isolated() {
        return local_fs::lookup(stagePath) == local_fs::Presence::Missing;
    }
    bool hash(const uint8_t* bytes,size_t n,recovery::Digest& digest) {
#ifdef ESP8266
        br_sha256_context ctx;
        br_sha256_init(&ctx);
        br_sha256_update(&ctx,bytes,n);
        br_sha256_out(&ctx,digest.bytes);
        return true;
#else
        return mbedtls_sha256_ret(bytes,n,digest.bytes,0) == 0;
#endif
    }
    bool valid(const uint8_t* bytes,size_t n) {
        struct Input {
            const uint8_t* cursor;
            size_t remaining;
            bool failed;
            int read() {
                if (!remaining) return -1;
                --remaining;
                return *cursor++;
            }
        } input{bytes,n,false};
        DynamicJsonDocument doc(documentCapacity);
        return doc.capacity() >= documentCapacity &&
               parseSettings(input,doc) == LocalSettingsSnapshot::JsonObject;
    }
    Read read(Path p,uint8_t* out,size_t capacity,size_t& n) {
        size_t expected = 0;
        const auto presence = local_fs::lookup(path(p),&expected);
        if (presence == local_fs::Presence::Missing) return Read::Missing;
        if (presence != local_fs::Presence::Regular) return Read::Error;
        auto f = FileFS.open(path(p),FILE_READ);
        if (!f) return Read::Error;
        n = f.size();
        const bool ok = n == expected && n <= capacity &&
                        (!n || static_cast<size_t>(f.read(out,n)) == n)
                        && f.position() == n && f.size() == n;
        f.close();
        return ok ? Read::Present : Read::Error;
    }
    bool create(Path p,const uint8_t* bytes,size_t n) {
        bool created = false;
        return p == Path::Next && local_fs::createStage(path(p),bytes,n,created);
    }
    bool replace(Path from,Path to) {
        return from == Path::Next && to != from && FileFS.rename(path(from),path(to));
    }
    bool removeNext() { return FileFS.remove(path(Path::Next)); }
};

// Keep the private bytes in one bounded heap buffer, never in an output
// document. Zero-copy parsing can overwrite parts of the input after hashing.
struct SnapshotInput {
    uint8_t bytes[maxSettings];
    ~SnapshotInput() {
        volatile uint8_t* p = bytes;
        for (size_t i=0; i<sizeof(bytes); ++i) p[i]=0;
    }
};

// Parse only the verified live generation or the fixed G12 RAM vector.
bool projectFields(RecoveryStore& store, uint8_t* bytes, size_t n, SettingsSafe& out) {
    recovery::Digest digest;
    StaticJsonDocument<JSON_OBJECT_SIZE(2)> filter;
    filter["name"] = true;
    filter["timezone"] = true;
    StaticJsonDocument<JSON_OBJECT_SIZE(2)> fields;
    if (deserializeJson(fields,reinterpret_cast<char*>(bytes),n,
                        DeserializationOption::Filter(filter)) || fields.overflowed()) return false;
    const char* name = fields["name"].as<const char*>();
    if (!name || !validDeviceName(name,strlen(name))) return false;

    // Reconstruct the output, never serialize the input, even when filtered.
    StaticJsonDocument<JSON_OBJECT_SIZE(2)> safe;
    safe["name"] = name;
    if (fields["timezone"].is<int>()) {
        const int offset = fields["timezone"].as<int>();
        if (offset >= -12 && offset <= 14) safe["timezone"] = offset;
    }
    const size_t length = measureJson(safe);
    if (safe.overflowed() || !length || length >= sizeof(out.json) ||
        serializeJson(safe,out.json,sizeof(out.json)) != length ||
        !store.hash(reinterpret_cast<const uint8_t*>(out.json),length,digest)) return false;
    memcpy(out.revision,digest.bytes,sizeof(out.revision));
    out.length = length;
    return true;
}

bool projectVerifiedSettings(SettingsSafe& out) {
    RecoveryStore store;
    using recovery::Path;
    if (!store.isolated() || local_fs::lookup(store.path(Path::Next)) != local_fs::Presence::Missing)
        return false;
    std::unique_ptr<SnapshotInput> input(new(std::nothrow) SnapshotInput);
    size_t n = 0;
    recovery::Digest digest;
    if (!input || store.read(Path::Live,input->bytes,maxSettings,n) != recovery::Read::Present ||
        !n || !store.hash(input->bytes,n,digest) || !(digest == activeDigest)) return false;
    return projectFields(store,input->bytes,n,out);
}

#if IOTM_RPC_SETTINGS_SELFTEST
bool projectDiagnostic(SettingsDiagnosticInput& input, SettingsSafe& out) {
    static_assert(sizeof(input.bytes) == maxSettings,"match snapshot allocation");
    // Same maximum escaped name as the G6 loopback test. No filesystem calls.
    const char prefix[] = R"({"name":")";
    const char suffix[] = R"(","timezone":-12,"ignored":true})";
    size_t n = sizeof(prefix)-1;
    memcpy(input.bytes,prefix,n);
    for (unsigned i = 0; i < 96; ++i) {
        input.bytes[n++] = '\\';
        input.bytes[n++] = '"';
    }
    memcpy(input.bytes+n,suffix,sizeof(suffix)-1);
    RecoveryStore store;
    return projectFields(store,input.bytes,n+sizeof(suffix)-1,out);
}
#endif
#else
const char* snapshotStatus(LocalSettingsSnapshot state) {
    switch (state) {
        case LocalSettingsSnapshot::NotFound: return "NOT_FOUND";
        case LocalSettingsSnapshot::JsonObject: return "JSON_OBJECT";
        case LocalSettingsSnapshot::Rejected: return "REJECTED";
        case LocalSettingsSnapshot::Unchecked: return "UNCHECKED";
    }
    return "UNCHECKED";
}

const char* recoveryStatus(LocalSettingsRecovery state) {
    switch (state) {
        case LocalSettingsRecovery::Ready: return "READY";
        case LocalSettingsRecovery::FilesystemUnavailable: return "FS_UNAVAILABLE";
        case LocalSettingsRecovery::LiveReviewRequired: return "LIVE_REVIEW_REQUIRED";
        case LocalSettingsRecovery::StageReviewRequired: return "STAGE_REVIEW_REQUIRED";
        case LocalSettingsRecovery::NotChecked: return "NOT_CHECKED";
    }
    return "NOT_CHECKED";
}

#endif

const char* localWriterUnavailableReason() {
    if (!localWritesAllowed())
        return "BOOT_RECOVERY_REVIEW_REQUIRED";
    return localSettingsGate.recoveryRequired() ? "OUTCOME_UNKNOWN_REBOOT_REQUIRED" :
                                                  "SETTINGS_WRITER_BUSY";
}

bool serializeLocalSettings(DynamicJsonDocument& doc, String& out) {
    const size_t n = measureJson(doc);
    return !doc.overflowed() && n && n <= maxSettings && out.reserve(n+1) &&
           serializeJson(doc,out)==n && out.length()==n;
}

// Both candidates are completely prepared before the first flash write.
// For a full local UI save, durable and active refer to the same String.
// A narrow local edit can preserve separate persistent and runtime fields.
SettingsCommit commitLocalPrepared(String& durable, String& active,
                                   bool skipIdentical,
                                   LocalSettingsWriteGate::Lease& lease,
                                   const char*& reason) {
#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
    (void)skipIdentical; // E2 skips identical durable bytes for both writers.
    RecoveryStore storage;
    std::unique_ptr<recovery::Recovery> journal(new(std::nothrow) recovery::Recovery);
    bool changed = false;
    reason = journal ? "RECOVERY_PREPARE_FAILED" : "RECOVERY_MEMORY";
    const auto result = journal ? journal->save(storage,
        reinterpret_cast<const uint8_t*>(durable.c_str()),durable.length(),activeDigest,changed)
        : SettingsCommit::NotCommitted;
    journal.reset();
    if (result == SettingsCommit::Committed) {
        settingsFlashJson = std::move(active);
        if (changed) onFlashWrite();
        reason = changed ? "COMMITTED_VERIFIED" : "UNCHANGED_VERIFIED";
    }
#else
    FixedPaths storage;
    reason = "LIVE_SETTINGS_MISSING";
    if (!storage.liveExists()) {
        lease.finish(SettingsCommit::NotCommitted);
        return SettingsCommit::NotCommitted;
    }
    reason = "STAGING_FILE_EXISTS";
    if (storage.stageExists()) {
        lease.finish(SettingsCommit::NotCommitted);
        return SettingsCommit::NotCommitted;
    }
    reason = "STAGE_WRITE_OR_VERIFY_FAILED";
    const auto result = persistPreparedLocalSettings(storage,
        reinterpret_cast<const uint8_t*>(durable.c_str()),durable.length(),
        skipIdentical,[&](bool wroteFlash) {
            settingsFlashJson = std::move(active);
            if (wroteFlash) onFlashWrite();
            reason = wroteFlash ? "COMMITTED_VERIFIED" : "UNCHANGED_VERIFIED";
        });
#endif
    if (result == SettingsCommit::Unknown)
        reason = "PROMOTE_OR_READBACK_UNKNOWN";
    lease.finish(result);
    return result;
}

bool prepareTimezoneCandidates(int timezone, String& durable, String& active) {
    // Keep unrelated persisted data and runtime-only fields separately.
    // Reuse one bounded JSON allocation; neither snapshot is changed in place.
    DynamicJsonDocument doc(documentCapacity);
    if (inspectSettingsSnapshot(livePath,doc) != LocalSettingsSnapshot::JsonObject) return false;
    doc["timezone"] = timezone;
    if (!serializeLocalSettings(doc,durable)) return false;
    doc.clear();
    if (!settingsFlashJson.length() || settingsFlashJson.length() > maxSettings ||
        deserializeJson(doc,settingsFlashJson) || doc.overflowed() ||
        !doc.is<JsonObject>()) return false;
    doc["timezone"] = timezone;
    return serializeLocalSettings(doc,active);
}
} // namespace

#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
static Result consumeRead(Operation operation, const Context& evidence, Delivery delivery,
                          SessionLease& lease, uint64_t nowMs, uint32_t sequence) {
    const auto envelope = checkEnvelope(evidence);
    if (envelope != Result::Allow) return envelope;
    if (delivery != Delivery::NonRetained) return Result::InvalidRequest;

    // Consume only bound, authenticated requests. Even a later storage
    // failure consumes the sequence. Ignore caller-supplied freshness bits.
    switch (lease.consume(nowMs,sequence)) {
        case SessionLease::Result::Accepted: break;
        case SessionLease::Result::Replay: return Result::Replay;
        case SessionLease::Result::InvalidSequence: return Result::InvalidRequest;
        default: return Result::Expired;
    }
    Context checked = evidence;
    checked.liveLease = checked.freshRequest = true;
    return authorize(operation,checked);
}

template<size_t N>
static bool publicIdentifier(const char (&value)[N]) {
    for (size_t i=0; i<N; ++i) {
        const char c = value[i];
        if (!c) return i != 0;
        if (!(c >= 'a' && c <= 'z') && !(c >= 'A' && c <= 'Z') &&
            !(c >= '0' && c <= '9') && c != '_' && c != '-') return false;
    }
    return false;
}

static Result finishProjection(const JsonDocument& safe, size_t limit, SettingsSafe& output) {
    const size_t length = measureJson(safe);
    RecoveryStore store;
    recovery::Digest digest;
    if (safe.overflowed() || !length || length > limit ||
        serializeJson(safe,output.json,sizeof(output.json)) != length ||
        !store.hash(reinterpret_cast<const uint8_t*>(output.json),length,digest)) {
        output = SettingsSafe{};
        return Result::Unavailable;
    }
    memcpy(output.revision,digest.bytes,sizeof(output.revision));
    output.length = length;
    return Result::Allow;
}

static bool projectEntry(JsonObject entry, const CatalogPage& row, bool item) {
    if (!publicIdentifier(row.id) || !publicIdentifier(row.kind)) return false;
    if (item) {
        if (!publicIdentifier(row.type)) return false;
        entry["id"] = static_cast<const char*>(row.id);
        entry["subtype"] = static_cast<const char*>(row.kind);
        entry["type"] = static_cast<const char*>(row.type);
    } else {
        entry["name"] = static_cast<const char*>(row.id);
        entry["widget"] = static_cast<const char*>(row.kind);
    }
    return true;
}

static bool projectEntry(JsonObject entry, const BindingPage& row, bool item) {
    if (!publicIdentifier(row.id) || !publicIdentifier(row.name)) return false;
    entry["id"] = static_cast<const char*>(row.id);
    if (item) {
        if (strlen(row.id)>40 || !publicIdentifier(row.subtype)) return false;
        entry["subtype"] = static_cast<const char*>(row.subtype);
        entry["widget"] = static_cast<const char*>(row.name);
    } else {
        const size_t n = strnlen(row.tab,sizeof(row.tab));
        if (n == sizeof(row.tab) || (n && !validDeviceName(row.tab,n)) ||
            !publicIdentifier(row.widget) || !strcmp(row.name,"nil") || !strcmp(row.widget,"nil") ||
            (row.date && strcmp(row.widget,"chart"))) return false;
        entry["name"] = static_cast<const char*>(row.name);
        entry["widget"] = static_cast<const char*>(row.widget);
        entry["tab"] = static_cast<const char*>(row.tab);
        entry["date"] = row.date;
    }
    return true;
}

template<class Row>
static Result readPage(ReadAuthority& authority, const Context& evidence, SessionLease& lease,
                       uint64_t nowMs, const ReadRequest& request, SettingsSafe& output,
                       bool (ReadAuthority::*provide)(uint16_t,Row&)) {
    if ((request.page == 0) != (request.generation == 0) || request.page > 2*PageCounts::limit)
        return Result::InvalidRequest;
    const auto auth = consumeRead(request.operation,evidence,request.delivery,lease,nowMs,request.sequence);
    if (auth != Result::Allow) return auth;
    Row row;
    if (!(authority.*provide)(request.page,row) || !row.generation ||
        row.items > PageCounts::limit || row.widgets > PageCounts::limit)
        return Result::Unavailable;
    if (request.page && request.generation != row.generation) return Result::RevisionConflict;
    if (request.page > row.items + row.widgets) return Result::InvalidRequest;
    StaticJsonDocument<JSON_OBJECT_SIZE(5)+JSON_OBJECT_SIZE(5)> safe;
    safe["generation"] = row.generation;
    safe["page"] = request.page;
    safe["items"] = row.items;
    safe["widgets"] = row.widgets;
    if (request.page && !projectEntry(safe.createNestedObject("entry"),row,request.page<=row.items))
        return Result::Unavailable;
    return finishProjection(safe,sizeof(output.json)-1,output);
}

static Result readConfigIndex(ReadAuthority& authority, const Context& evidence, Delivery delivery,
                              SessionLease& lease, uint64_t nowMs, uint32_t sequence, SettingsSafe& output) {
    output = SettingsSafe{};
    const auto auth = consumeRead(Operation::ReadConfigIndex,evidence,delivery,lease,nowMs,sequence);
    if (auth != Result::Allow) return auth;
    ConfigIndex index;
    if (!authority.measureConfig(index) || !index.valid()) return Result::Unavailable;
    StaticJsonDocument<JSON_OBJECT_SIZE(6)> safe;
    safe["generation"] = index.generation;
    safe["items"] = index.items;
    safe["widgets"] = index.widgets;
    safe["config"] = index.config;
    safe["layout"] = index.layout;
    safe["scenario"] = index.scenario;
    return finishProjection(safe,128,output);
}

static Result readSettingsSafe(const Context& evidence, Delivery delivery, SessionLease& lease,
                        uint64_t nowMs, uint32_t sequence, SettingsSafe& output
#if IOTM_RPC_SETTINGS_SELFTEST
                        , SettingsDiagnosticInput* diagnostic = nullptr
#endif
                        ) {
    output = SettingsSafe{};
    const auto auth = consumeRead(Operation::ReadSettingsSafe,evidence,delivery,lease,nowMs,sequence);
    if (auth != Result::Allow) return auth;
#if IOTM_RPC_SETTINGS_SELFTEST
    if (diagnostic) return projectDiagnostic(*diagnostic,output) ? Result::Allow : Result::Unavailable;
#endif
    if (!localWritesAllowed() || localSettingsGate.recoveryRequired()) return Result::Unavailable;
    LocalSettingsWriteGate::Lease guard(localSettingsGate);
    if (!guard.acquired()) return Result::Busy;
    const bool ok = projectVerifiedSettings(output);
    guard.finish(SettingsCommit::NotCommitted); // No writes on any path.
    if (!ok) output = SettingsSafe{};
    return ok ? Result::Allow : Result::Unavailable;
}

static Result checkReadState(const ReadState& state, LocalOwnerAuthority& local, OwnerLogin& login) {
    const auto owner = local.verify(state.binding.device,login);
    if (owner != Result::Allow) return owner;
    const auto& grant = state.grant;
    const auto& bound = state.binding;
    if (!state.cleanSession || !state.brokerRejectsRetainedRequests ||
        !state.deviceTlsVerified || !state.clientWssVerified ||
        !state.authenticatedPrivateSession || !bound.connection || !bound.session ||
        !bound.device || !bound.principal ||
        grant.device != bound.device ||
        grant.principal != bound.principal || !grant.revision || grant.operation() == Operation::Unknown)
        return Result::Unauthorized;
    switch (grant.role) {
        case ReadRole::Viewer:
        case ReadRole::Operator:
        case ReadRole::Admin: return Result::Allow;
        default: return Result::Unauthorized;
    }
}

void SettingsReadSession::close() {
    lease_.close();
    material_.clear();
    // Keep the last generation so reopening cannot reset its sequence window.
    approved_ = false;
    const auto generation = consent_.binding.session;
    consent_ = ReadConsent{};
    consent_.binding.session = generation;
}

Result SettingsReadSession::prepare(uint32_t durationMs, ReadConsent& prompt) {
    prompt = ReadConsent{};
    const auto state = authority_.current();
    OwnerLogin login;
    const auto allowed = checkReadState(state,local_,login);
    if (allowed != Result::Allow) {
        close();
        return allowed;
    }
    if (state.binding.session <= consent_.binding.session) {
        recheck(state);
        return Result::Replay;
    }
    close();
    if (!lease_.open(state.nowMs,durationMs)) return Result::InvalidRequest;
    consent_.binding = state.binding;
    consent_.operation = state.grant.operation();
    consent_.owner = login.identity;
    consent_.ownerLogin = login.generation;
    consent_.grantRevision = state.grant.revision;
    consent_.role = state.grant.role;
    consent_.durationMs = durationMs;
    prompt = consent_;
    return Result::Allow;
}

Result SettingsReadSession::approve(const ReadConsent& displayed) {
    const auto status = recheck(authority_.current());
    if (status != Result::Allow) return status;
    if (approved_) return Result::Replay;
    if (!consent_.binding.matches(displayed.binding) ||
        consent_.operation != displayed.operation ||
        !consent_.owner.matches(displayed.owner) ||
        consent_.ownerLogin != displayed.ownerLogin ||
        consent_.grantRevision != displayed.grantRevision ||
        consent_.role != displayed.role || consent_.durationMs != displayed.durationMs) {
        close();
        return Result::Unauthorized;
    }
    approved_ = true;
    return Result::Allow;
}

Result SettingsReadSession::recheck(const ReadState& state) {
    if (lease_.checkTime(state.nowMs) != SessionLease::Result::Accepted) {
        close();
        return Result::Expired;
    }
    OwnerLogin login;
    Result result = checkReadState(state,local_,login);
    if (result == Result::Allow && (!consent_.binding.matches(state.binding) ||
        consent_.operation != state.grant.operation() ||
        !consent_.owner.matches(login.identity) || consent_.ownerLogin != login.generation ||
        consent_.grantRevision != state.grant.revision || consent_.role != state.grant.role))
        result = Result::Unauthorized;
    if (result != Result::Allow) close();
    return result;
}

void SettingsReadSession::tick() {
    // Pending prompts also expire when no MQTT requests arrive.
    if (consent_.durationMs) recheck(authority_.current());
}

Result SettingsReadSession::install(settings_channel::Material& handoff) {
    auto status = checkBinding(handoff.binding);
    if (status == Result::Allow) {
        const auto& keys = handoff.keys;
        if (material_.binding.session) status = Result::Replay;
        else if (!session_keys::nonzero(keys.clientToDevice) ||
                 !session_keys::nonzero(keys.deviceToClient) ||
                 !memcmp(keys.clientToDevice,keys.deviceToClient,session_keys::keyBytes))
            status = Result::Unauthorized;
        else {
            material_.binding = handoff.binding;
            material_.keys = keys;
            memcpy(material_.context,handoff.context,sizeof(material_.context));
        }
    }
    handoff.clear();
    return status;
}

Result SettingsReadSession::checkBinding(const ReadBinding& binding) {
    const Result status = recheck(authority_.current());
    if (status != Result::Allow) return status;
    if (!approved_) return Result::Disabled;
    return consent_.binding.matches(binding) ? Result::Allow : Result::Unauthorized;
}

Result SettingsReadSession::read(const ReadRequest& request, SettingsSafe& output) {
    output = SettingsSafe{};
    const auto state = authority_.current();
    const Result current = recheck(state);
    if (current != Result::Allow) return current;
    if (!approved_) return Result::Disabled;
    if (!consent_.binding.matches(request.binding)) return Result::Unauthorized;
    if (request.operation != consent_.operation) return Result::Unsupported;

    Context evidence;
    evidence.localOptIn = approved_;
    evidence.authenticated = state.authenticatedPrivateSession;
    evidence.privateChannel = state.deviceTlsVerified && state.clientWssVerified;
    evidence.deviceAndPrincipalBound = true; // checked against session and ACL above
    evidence.validEnvelope = request.validEnvelope;
    evidence.readScope = state.grant.settingsSafe;
    evidence.configIndexScope = state.grant.configIndex;
    evidence.catalogScope = state.grant.catalog;
    evidence.bindingsScope = state.grant.bindings;
    Result result;
    if (request.operation == Operation::ReadBindings)
        result = readPage(authority_,evidence,lease_,state.nowMs,request,output,&ReadAuthority::bindingPage);
    else if (request.operation == Operation::ReadCatalog)
        result = readPage(authority_,evidence,lease_,state.nowMs,request,output,&ReadAuthority::catalogPage);
    else if (request.operation == Operation::ReadConfigIndex)
        result = readConfigIndex(authority_,evidence,request.delivery,lease_,state.nowMs,request.sequence,output);
    else
        result = readSettingsSafe(evidence,request.delivery,lease_,state.nowMs,request.sequence,output
#if IOTM_RPC_SETTINGS_SELFTEST
        , diagnostic_
#endif
        );
    if (result != Result::Allow) return result;
    const auto finalCheck = recheck(authority_.current());
    if (finalCheck != Result::Allow) output = SettingsSafe{};
    return finalCheck;
}

bool recoverLocalSettingsAtBoot(bool mounted) {
    if (recoveryChecked) return recoveryCanStart;
    recoveryChecked = true;
    using recovery::Boot;
    Boot result = Boot::Manual;
    if (mounted) {
        RecoveryStore storage;
        std::unique_ptr<recovery::Recovery> journal(new(std::nothrow) recovery::Recovery);
        if (journal) result = journal->boot(storage,activeDigest);
    }
    // Incomplete preparation cannot supersede the verified live generation.
    recoveryCanStart = result != Boot::Manual;
    recoveryReady = recoveryCanStart && result != Boot::ReadOnly;
    Serial.print(F("Local settings recovery E2: "));
    Serial.println(!mounted ? "FS_UNAVAILABLE" :
        result == Boot::Ready ? "READY" : result == Boot::Aborted ? "PREPARE_ABORTED" :
        result == Boot::Replayed ? "COMMIT_REPLAYED" :
        result == Boot::ReadOnly ? "LIVE_READ_ONLY_MANUAL_REVIEW" : "MANUAL_RECOVERY_REQUIRED");
    return recoveryCanStart;
}
#else
void inspectLocalSettingsRecoveryAtBoot(bool mounted) {
    if (localSettingsBootRecovery.checked()) return;
    LocalSettingsSnapshot live = LocalSettingsSnapshot::Unchecked;
    LocalSettingsSnapshot stage = LocalSettingsSnapshot::Unchecked;
    if (mounted) {
        // The single bounded document is released before loading live settings.
        DynamicJsonDocument doc(documentCapacity);
        live = inspectSettingsSnapshot(livePath,doc);
        stage = inspectSettingsSnapshot(stagePath,doc);
    }
    localSettingsBootRecovery.observe(mounted,live,stage);
    Serial.print(F("Local settings boot recovery: "));
    Serial.print(recoveryStatus(localSettingsBootRecovery.state()));
    Serial.print(F(" (live="));
    Serial.print(snapshotStatus(live));
    Serial.print(F(", stage="));
    Serial.print(snapshotStatus(stage));
    Serial.println(F(")"));
}

#endif

SettingsCommit saveLocalSettingsTransaction(const uint8_t* bytes,size_t length,const char*& reason) {
    if (!localWritesAllowed() || !localSettingsGate.available()) {
        reason = localWriterUnavailableReason();
        return SettingsCommit::NotCommitted;
    }
    reason = "INVALID_PAYLOAD";
    if (!bytes || !length || length > maxSettings ||
        memchr(bytes,0,length)) return SettingsCommit::NotCommitted;
    String candidate;
    {
        DynamicJsonDocument doc(documentCapacity);
        reason = "JSON_MEMORY";
        if (doc.capacity() < documentCapacity) return SettingsCommit::NotCommitted;
        reason = "INVALID_SETTINGS_JSON";
        if (deserializeJson(doc,reinterpret_cast<const char*>(bytes),length) ||
            doc.overflowed() || !doc.is<JsonObject>()) return SettingsCommit::NotCommitted;
        const char* name = doc["name"].as<const char*>();
        const char* user = doc["weblogin"].as<const char*>();
        const char* pass = doc["webpass"].as<const char*>();
        reason = "INVALID_DEVICE_NAME";
        if (!name || !validDeviceName(name,strlen(name))) return SettingsCommit::NotCommitted;
        // Keep local web authentication enabled. Factory credentials are allowed
        // only under the existing local authentication policy; no MQTT write authority.
        if (const char* error = localSaveCredentialError(user,pass)) {
            reason = error;
            return SettingsCommit::NotCommitted;
        }
        reason = "SERIALIZATION_FAILED";
        const size_t n = measureJson(doc);
        if (!n || n > maxSettings || !candidate.reserve(n+1) ||
            serializeJson(doc,candidate)!=n || candidate.length()!=n)
            return SettingsCommit::NotCommitted;
    }
    LocalSettingsWriteGate::Lease lease(localSettingsGate);
    if (!lease.acquired()) {
        reason = localWriterUnavailableReason();
        return SettingsCommit::NotCommitted;
    }
    return commitLocalPrepared(candidate,candidate,false,lease,reason);
}

SettingsCommit saveLocalTimezoneTransaction(int timezone,const char*& reason) {
    // This internal SoftRTC path changes only the integer UTC offset.
    // It is not an RPC or a general-purpose settings mutation interface.
    reason = "INVALID_TIMEZONE";
    if (timezone < -12 || timezone > 14) return SettingsCommit::NotCommitted;
    if (!localWritesAllowed()) {
        reason = localWriterUnavailableReason();
        return SettingsCommit::NotCommitted;
    }
    LocalSettingsWriteGate::Lease lease(localSettingsGate);
    if (!lease.acquired()) {
        reason = localWriterUnavailableReason();
        return SettingsCommit::NotCommitted;
    }
    String durable, active;
    reason = "TIMEZONE_PREPARATION_FAILED";
    if (!prepareTimezoneCandidates(timezone,durable,active)) {
        lease.finish(SettingsCommit::NotCommitted);
        return SettingsCommit::NotCommitted;
    }
    return commitLocalPrepared(durable,active,true,lease,reason);
}
#endif

bool LittleFsNameBackend::read(NameSnapshot& snapshot) {
    DynamicJsonDocument doc(documentCapacity);
    return loadSettings(doc) && extractName(doc,snapshot);
}

NameCommitResult LittleFsNameBackend::replace(const NameSnapshot& expected, const char* next, size_t n) {
    if (!validDeviceName(next,n)) return NameCommitResult::NotCommitted;
    String serialized;
    {
        DynamicJsonDocument doc(documentCapacity);
        NameSnapshot actual;
        if (!loadSettings(doc) || !extractName(doc,actual) ||
            !actual.same(expected.value,expected.size)) return NameCommitResult::NotCommitted;
        char name[97] = {};
        memcpy(name,next,n);
        doc["name"] = name;
        if (doc.overflowed()) return NameCommitResult::NotCommitted;
        const size_t size = measureJson(doc);
        if (!size || size > maxSettings || !serialized.reserve(size+1) ||
            serializeJson(doc,serialized) != size || serialized.length() != size)
            return NameCommitResult::NotCommitted;
    }
    FixedPaths storage;
    const auto result = commitSettings(storage,
        reinterpret_cast<const uint8_t*>(serialized.c_str()),serialized.length());
    if (result == SettingsCommit::Committed) return NameCommitResult::Committed;
    if (result == SettingsCommit::Unknown) return NameCommitResult::Unknown;
    return NameCommitResult::NotCommitted;
}
#else
bool LittleFsNameBackend::read(NameSnapshot&) { return false; }
NameCommitResult LittleFsNameBackend::replace(const NameSnapshot&,const char*,size_t) {
    return NameCommitResult::NotCommitted;
}
#endif
} // namespace iotm_rpc
