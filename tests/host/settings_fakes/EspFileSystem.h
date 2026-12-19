#pragma once
// Host stand-ins for only the SDK calls made by RpcSettingsBackend.cpp.
// All paths and serial output stay in memory.
#include <cassert>
#include <cstring>
#include <memory>
#include <string>
#define ESP8266 1
#define esp8266_4mb 1
#define STANDARD_WEB_SERVER 1
#define STANDARD_WEB_SOCKETS 1
#define USE_LITTLEFS 1
#define FILE_READ "r"
#define FileFS LittleFS
#define F(x) x

struct String : std::string {
    using std::string::operator=;
    bool reserve(size_t n) { std::string::reserve(n); return true; }
    size_t write(uint8_t c) { push_back(c); return 1; }
    size_t write(const uint8_t* p,size_t n) { append(reinterpret_cast<const char*>(p),n); return n; }
    size_t offset = 0;
    int read() { return offset < size() ? static_cast<uint8_t>(at(offset++)) : -1; }
};
static String settingsFlashJson;
static struct Console {
    std::string log;
    void print(const char* s) { log += s; }
    void println(const char* s) { print(s); log += '\n'; }
} Serial;

struct Entry {
    std::string bytes;
    bool missing = false, lookupError = false, openError = false, badPosition = false;
    size_t failAt = std::string::npos;
    bool wrongSize = false;
};
static struct Disk {
    Entry live, stage, next, decision;
    unsigned failRenameAt = 0, renames = 0;
    unsigned lookups = 0, opens = 0, mutations = 0, publications = 0;
    unsigned lookupFailureAt = 0;
    bool collision = false, renameError = false;
    Entry& entry(const char* path) {
        if (!strcmp(path,"/settings.json")) return live;
        if (!strcmp(path,"/.rpc-settings.next")) return next;
        if (!strcmp(path,"/.rpc-settings.commit")) return decision;
        assert(!strcmp(path,"/.rpc-settings.tmp"));
        return stage;
    }
} disk;
inline void onFlashWrite() { ++disk.publications; }

struct lfs_t {};
struct lfs_info { int type; size_t size; };
struct lfs_file_t { Entry* entry; };
using lfs_ssize_t = int;
enum { LFS_TYPE_REG = 1, LFS_ERR_NOENT = -2, LFS_O_CREAT = 2, LFS_O_EXCL = 4, LFS_O_WRONLY = 8 };
inline int lfs_stat(lfs_t*,const char* path,lfs_info* info) {
    if (++disk.lookups == disk.lookupFailureAt) return -5;
    auto& entry = disk.entry(path);
    info->type = LFS_TYPE_REG;
    info->size = entry.bytes.size() + entry.wrongSize;
    return entry.lookupError ? -5 : entry.missing ? LFS_ERR_NOENT : 0;
}
inline int lfs_file_open(lfs_t*,lfs_file_t* file,const char* path,int flags) {
    assert(flags == (LFS_O_CREAT | LFS_O_EXCL | LFS_O_WRONLY));
    auto& entry = disk.entry(path);
    assert(&entry == &disk.stage || &entry == &disk.next);
    if (disk.collision) {
        entry.bytes = "other writer";
        entry.missing = false;
    }
    if (!entry.missing) return -17;
    ++disk.mutations;
    entry.missing = false;
    file->entry = &entry;
    return 0;
}
inline int lfs_file_write(lfs_t*,lfs_file_t* file,const void* data,size_t n) {
    ++disk.mutations;
    file->entry->bytes.assign(static_cast<const char*>(data),n);
    return n;
}
inline int lfs_file_close(lfs_t*,lfs_file_t*) { return 0; }

namespace fs {
struct FSImpl {};
struct File {
    Entry* entry;
    size_t pos;
    explicit operator bool() const { return entry != nullptr; }
    size_t size() const { return entry->bytes.size(); }
    size_t position() const { return pos + entry->badPosition; }
    int read() {
        if (pos == entry->failAt || pos >= size()) return -1;
        return static_cast<uint8_t>(entry->bytes[pos++]);
    }
    size_t read(uint8_t* bytes,size_t n) {
        size_t i = 0;
        for (; i<n; ++i) {
            const int c = read();
            if (c < 0) break;
            bytes[i] = c;
        }
        return i;
    }
    void close() { entry = nullptr; }
};
struct FS {
    std::shared_ptr<FSImpl> impl;
    File open(const char* path,const char* mode) {
        assert(!strcmp(mode,"r"));
        ++disk.opens;
        auto& e = disk.entry(path);
        return {e.missing || e.openError ? nullptr : &e,0};
    }
    bool remove(const char* path) {
        ++disk.mutations;
        disk.entry(path).missing = true;
        return true;
    }
    bool rename(const char* from,const char* to) {
        ++disk.mutations;
        if (++disk.renames == disk.failRenameAt || disk.renameError) return false;
        disk.entry(to) = disk.entry(from);
        disk.entry(from).missing = true;
        return true;
    }
protected:
    std::shared_ptr<FSImpl> getImpl() { return impl; }
};
} // namespace fs
namespace littlefs_impl {
struct LittleFSImpl : fs::FSImpl {
protected:
    bool _mounted = true;
    lfs_t volume;
    lfs_t* getFS() { return &volume; }
};
}
static fs::FS LittleFS{std::make_shared<littlefs_impl::LittleFSImpl>()};
