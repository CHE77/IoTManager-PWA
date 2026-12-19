#pragma once
#include <EspFileSystem.h>
#ifdef ESP32
#include <esp_littlefs.h>
#include <errno.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

// Only for the two reviewed LittleFS profiles. FileFS.exists() folds
// lookup errors into false, and FILE_WRITE can truncate a previous stage.
namespace iotm_rpc {
namespace local_fs {
enum class Presence { Missing, Regular, Uncertain };

#ifdef ESP8266
// Core 3.0.2 exposes lfs_stat only below FS. Take protected member
// pointers with their actual base types; never cast a base to an accessor.
struct FsAccess : fs::FS {
    static fs::FSImpl* implementation() {
        return (LittleFS.*&FsAccess::getImpl)().get();
    }
};
struct LittleFsAccess : littlefs_impl::LittleFSImpl {
    static lfs_t* mounted() {
        // The core constructs the global LittleFS with LittleFSImpl.
        auto* impl = static_cast<LittleFSImpl*>(FsAccess::implementation());
        if (!impl || !(impl->*&LittleFsAccess::_mounted)) return nullptr;
        return (impl->*&LittleFsAccess::getFS)();
    }
};

inline Presence lookup(const char* path, size_t* length = nullptr) {
    auto* fs = LittleFsAccess::mounted();
    if (!fs) return Presence::Uncertain;
    lfs_info info;
    const int rc = lfs_stat(fs,path,&info);
    if (rc == LFS_ERR_NOENT) return Presence::Missing;
    if (rc != 0 || info.type != LFS_TYPE_REG) return Presence::Uncertain;
    if (length) *length = info.size;
    return Presence::Regular;
}

inline bool createStage(const char* path, const uint8_t* data, size_t n, bool& created) {
    auto* fs = LittleFsAccess::mounted();
    lfs_file_t file;
    if (!fs || lfs_file_open(fs,&file,path,LFS_O_WRONLY | LFS_O_CREAT | LFS_O_EXCL))
        return false;
    created = true;
    const bool written = lfs_file_write(fs,&file,data,n) == static_cast<lfs_ssize_t>(n);
    return lfs_file_close(fs,&file) == 0 && written;
}
#elif defined(ESP32)
// Match LittleFS.begin()'s default VFS mount and partition on core 2.0.14.
constexpr char stageVfsPath[] = "/littlefs/.rpc-settings.tmp";
inline const char* writablePath(const char* path) {
    if (!strcmp(path,"/.rpc-settings.tmp")) return stageVfsPath;
#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
    if (!strcmp(path,"/.rpc-settings.next")) return "/littlefs/.rpc-settings.next";
#endif
    return nullptr;
}
inline Presence lookup(const char* path, size_t* length = nullptr) {
    if (!esp_littlefs_mounted("spiffs")) return Presence::Uncertain;
    const char* full = !strcmp(path,"/settings.json") ? "/littlefs/settings.json" :
#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
                       !strcmp(path,"/.rpc-settings.commit") ? "/littlefs/.rpc-settings.commit" :
#endif
                       writablePath(path);
    if (!full) return Presence::Uncertain;
    struct stat info;
    errno = 0;
    if (::stat(full,&info) == 0) {
        if (!S_ISREG(info.st_mode) || info.st_size < 0) return Presence::Uncertain;
        if (length) *length = static_cast<size_t>(info.st_size);
        return Presence::Regular;
    }
    return errno == ENOENT ? Presence::Missing : Presence::Uncertain;
}

inline bool createStage(const char* path, const uint8_t* data, size_t n, bool& created) {
    const char* full = writablePath(path);
    if (!full || !esp_littlefs_mounted("spiffs")) return false;
    const int fd = ::open(full,O_WRONLY | O_CREAT | O_EXCL,0600);
    if (fd < 0) return false;
    created = true;
    const bool written = ::write(fd,data,n) == static_cast<ssize_t>(n);
    return ::close(fd) == 0 && written;
}
#endif
} // namespace local_fs
} // namespace iotm_rpc
