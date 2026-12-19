#pragma once
// H2/H3. Host-only, single synthetic owner and device per disposable lab.
// Include after the E2 backend. No changes to the board's settings schema.
#include <algorithm>
#include <cerrno>
#include <fcntl.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <unistd.h>
#include <string>

namespace rename_lab {
using namespace iotm_rpc;
using recovery::Path;
using recovery::Read;

// E2 commits the synthetic settings, generation and bounded receipt history
// together. None of the metadata is projected into settingsSafe.
struct Store {
    int directory = -1;
    unsigned replacements = 0;
    bool interruptBeforeDecision = false;
    unsigned interruptAfter = 0; // unit tests simulate loss of the acknowledgement
    Store() = default;
    Store(const Store&) = delete;
    ~Store() { if (directory >= 0) ::close(directory); }

    bool lock() {
        directory = ::open(".",O_DIRECTORY | O_RDONLY);
        return directory >= 0 && !flock(directory,LOCK_EX | LOCK_NB);
    }
    const char* file(Path path) const {
        return path == Path::Live ? "rename.live" :
               path == Path::Next ? "rename.next" : "rename.decision";
    }
    bool isolated() const { return directory >= 0; }
    bool hash(const uint8_t* data,size_t n,recovery::Digest& digest) {
        return RecoveryStore{}.hash(data,n,digest);
    }
    static bool idValid(const std::string& id) {
        return id.size() == 32 && id.find_first_not_of("0123456789abcdef") == std::string::npos;
    }
    static bool decode(const uint8_t* data,size_t n,DynamicJsonDocument& doc) {
        if (!data || !n || n > 4096 || deserializeJson(doc,data,n) || doc.overflowed()) return false;
        const auto settings = doc["settings"].as<JsonObjectConst>();
        const auto receipts = doc["receipts"].as<JsonArrayConst>();
        const auto name = settings["name"].as<const char*>();
        const auto revision = doc["revision"].as<uint32_t>();
        if (!revision || !name || !validDeviceName(name,strlen(name)) ||
            receipts.isNull() || receipts.size() != std::min<size_t>(8,revision-1)) return false;
        uint32_t base = revision - receipts.size();
        for (JsonObjectConst receipt : receipts) {
            const char* value = receipt["name"].as<const char*>();
            const char* id = receipt["id"].as<const char*>();
            if (!id || !idValid(id) || !value || !validDeviceName(value,strlen(value)) ||
                receipt["base"].as<uint32_t>() != base++) return false;
            if (base == revision && strcmp(name,value)) return false;
        }
        return true;
    }
    bool valid(const uint8_t* data,size_t n) {
        DynamicJsonDocument doc(8192);
        return decode(data,n,doc);
    }
    Read read(Path path,uint8_t* bytes,size_t cap,size_t& n) {
        int fd = openat(directory,file(path),O_RDONLY | O_NOFOLLOW);
        if (fd < 0) return errno == ENOENT ? Read::Missing : Read::Error;
        struct stat st;
        n = 0;
        bool ok = !fstat(fd,&st) && S_ISREG(st.st_mode) && st.st_size >= 0 &&
                  static_cast<size_t>(st.st_size) <= cap;
        while (ok && n < static_cast<size_t>(st.st_size)) {
            const auto chunk = ::read(fd,bytes+n,st.st_size-n);
            if (chunk <= 0) ok = false;
            else n += chunk;
        }
        ::close(fd);
        return ok ? Read::Present : Read::Error;
    }
    bool create(Path path,const uint8_t* bytes,size_t n) {
        const int fd = openat(directory,file(path),O_WRONLY | O_CREAT | O_EXCL,0600);
        if (fd < 0) return false;
        const bool written = ::write(fd,bytes,n) == static_cast<ssize_t>(n) && !fsync(fd);
        return !::close(fd) && written && !fsync(directory);
    }
    bool replace(Path from,Path to) {
        if (interruptBeforeDecision && to == Path::Decision) return false;
        if (renameat(directory,file(from),directory,file(to)) || fsync(directory)) return false;
        return ++replacements != interruptAfter;
    }
    bool removeNext() {
        return !unlinkat(directory,file(Path::Next),0) && !fsync(directory);
    }
};

struct Reply {
    const char* result;
    uint32_t revision;
    std::string name;
    Reply(const char* status,uint32_t rev=0,const std::string& value={})
        : result(status), revision(rev), name(value) {}
};

class Editor {
    recovery::Digest active{};
    bool ready = false;

    bool load(DynamicJsonDocument& doc) {
        uint8_t bytes[4096];
        size_t n = 0;
        recovery::Digest digest;
        return store.read(Path::Live,bytes,sizeof(bytes),n) == Read::Present &&
            store.hash(bytes,n,digest) && digest == active && Store::decode(bytes,n,doc);
    }
    // The MQTT host fixture reads from its original synthetic E2 volume.
    // Publish only a verified readback, never a proposed document.
    bool publish(const DynamicJsonDocument& doc) {
        std::string bytes;
        if (!serializeJson(doc["settings"],bytes)) return false;
        recovery::Digest digest;
        if (!store.hash(reinterpret_cast<const uint8_t*>(bytes.data()),bytes.size(),digest))
            return false;
        disk.live.bytes = bytes;
        settingsFlashJson = bytes;
        activeDigest = digest;
        return true;
    }
public:
    Store store;

    bool boot() {
        recovery::Recovery recovery;
        if (!store.lock()) return false;
        const auto outcome = recovery.boot(store,active);
        if (outcome == recovery::Boot::Manual || outcome == recovery::Boot::ReadOnly) return false;
        DynamicJsonDocument doc(8192);
        ready = load(doc) && publish(doc);
        return ready;
    }

    // Called only on the serialized local owner pipe after a current owner
    // and lease check. No remote viewer grant can select this operation.
    Reply execute(char action,const std::string& id={},uint32_t base=0,const std::string& name={}) {
        if (!ready || !localWritesAllowed() || localSettingsGate.recoveryRequired()) return "UNKNOWN";
        if (action != 'S' && action != 'Q' && action != 'W') return "INVALID";
        if (action != 'S' && !Store::idValid(id)) return "INVALID";
        if (action == 'W' && (!base || !validDeviceName(name.data(),name.size()))) return "INVALID";
        LocalSettingsWriteGate::Lease lease(localSettingsGate);
        if (!lease.acquired()) return "BUSY";
        DynamicJsonDocument doc(8192);
        if (!load(doc)) {
            ready = false;
            lease.finish(SettingsCommit::Unknown);
            return "UNKNOWN";
        }
        const uint32_t revision = doc["revision"];
        const std::string old = doc["settings"]["name"].as<const char*>();
        auto reply = [&](const char* status) {
            lease.finish(SettingsCommit::NotCommitted);
            return Reply(status,revision,old);
        };
        if (action == 'S') return reply("CURRENT");
        JsonArray receipts = doc["receipts"].as<JsonArray>();
        for (JsonObjectConst receipt : receipts) {
            if (id != receipt["id"].as<const char*>()) continue;
            if (action == 'W' && (base != receipt["base"].as<uint32_t>() ||
                name != receipt["name"].as<const char*>())) return reply("ID_REUSED");
            return reply("CONFIRMED");
        }
        if (action == 'Q') return reply("UNCONFIRMED");
        if (base != revision) return reply("CONFLICT");
        if (old == name) return reply("UNCHANGED");
        if (revision == UINT32_MAX) return reply("FULL");
        if (receipts.size() == 8) receipts.remove(0);
        JsonObject receipt = receipts.createNestedObject();
        receipt["id"] = id.c_str();
        receipt["name"] = name.c_str();
        receipt["base"] = base;
        doc["revision"] = revision+1;
        doc["settings"]["name"] = name.c_str();
        std::string bytes;
        if (doc.overflowed() || !serializeJson(doc,bytes) || bytes.size() > 4096)
            return reply("FULL");
        recovery::Recovery journal;
        bool changed = false;
        auto result = journal.save(store,reinterpret_cast<const uint8_t*>(bytes.data()),
                                   bytes.size(),active,changed);
        if (result == SettingsCommit::NotCommitted) return reply("FAILED");
        if (result == SettingsCommit::Committed && changed && load(doc) &&
            doc["revision"].as<uint32_t>() == revision+1 &&
            name == doc["settings"]["name"].as<const char*>() && publish(doc)) {
            lease.finish(SettingsCommit::Committed);
            return Reply("APPLIED",revision+1,name);
        }
        ready = false;
        lease.finish(SettingsCommit::Unknown);
        return "UNKNOWN";
    }
};
} // namespace rename_lab
