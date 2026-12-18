#include "RpcSettingsBackend.h"
#include "RpcSettingsCommit.h"
#include "LocalSettingsWriteGate.h"
#include "RpcLocalSavePolicy.h"
#include "EspFileSystem.h"
#include <ArduinoJson.h>
#include <utility>
#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 1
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
    bool stageMatches(const uint8_t* p,size_t n) { return fileMatches(stagePath,p,n); }
    bool liveMatches(const uint8_t* p,size_t n) { return fileMatches(livePath,p,n); }
    void discardStage() { FileFS.remove(stagePath); }
    bool promote() { return FileFS.rename(stagePath,livePath); }
};
} // namespace

#if IOTM_RPC_LOCAL_SETTINGS_TRANSACTION == 1
SettingsCommit saveLocalSettingsTransaction(const uint8_t* bytes,size_t length,const char*& reason) {
    static LocalSettingsWriteGate gate;
    if (!gate.available()) {
        reason = gate.recoveryRequired() ? "OUTCOME_UNKNOWN_REBOOT_REQUIRED" :
                                           "SETTINGS_WRITER_BUSY";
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
    LocalSettingsWriteGate::Lease lease(gate);
    if (!lease.acquired()) {
        reason = gate.recoveryRequired() ? "OUTCOME_UNKNOWN_REBOOT_REQUIRED" :
                                           "SETTINGS_WRITER_BUSY";
        return SettingsCommit::NotCommitted;
    }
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
    const auto result = commitSettings(storage,
        reinterpret_cast<const uint8_t*>(candidate.c_str()),candidate.length());
    if (result == SettingsCommit::Committed) {
        settingsFlashJson = std::move(candidate);
        onFlashWrite();
        reason = "COMMITTED_VERIFIED";
    } else if (result == SettingsCommit::Unknown) {
        reason = "PROMOTE_OR_READBACK_UNKNOWN";
    }
    lease.finish(result);
    return result;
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
