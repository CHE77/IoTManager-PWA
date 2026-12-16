#include "RpcSettingsBackend.h"
#include "RpcSettingsCommit.h"
#include "EspFileSystem.h"
#include <ArduinoJson.h>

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
