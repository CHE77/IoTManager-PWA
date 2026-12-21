#pragma once
#include "LocalScenarioTransaction.h"
#include <lfs.h>
#ifdef ESP8266
#include <bearssl/bearssl_hash.h>
#endif

namespace iotm_rpc { namespace scenario {

// Mounted, dedicated LittleFS instance. Hash supplies SHA-256 from an existing
// platform library. No filenames or offsets are accepted from the network.
template<class Hash>
class LittleFs {
    lfs_t* fs;
    static const char* path(Path p) {
        switch (p) {
        case Path::Live: return "/scenario.txt";
        case Path::Config: return "/config.json";
        case Path::Backup: return "/.scn-backup";
        case Path::Temp: return "/.scn-temp";
        case Path::Next: return "/.scn-next";
        }
        return nullptr;
    }

public:
    using Hasher=Hash;
    explicit LittleFs(lfs_t* mounted):fs(mounted) {}
    class Reader {
        lfs_t* fs;
        lfs_file_t file{};
        bool open=false;
    public:
        Reader(lfs_t* mounted, Path p):fs(mounted) {
            open=fs && !lfs_file_open(fs,&file,path(p),LFS_O_RDONLY);
        }
        Reader(LittleFs& store, Path p):Reader(store.fs,p) {}
        Reader(const Reader&)=delete;
        Reader& operator=(const Reader&)=delete;
        ~Reader() { if (open) close(); }
        bool size(size_t n) {
            return open && lfs_file_size(fs,&file)==static_cast<lfs_soff_t>(n);
        }
        bool read(uint8_t* bytes, size_t n) {
            return open && lfs_file_read(fs,&file,bytes,n)==static_cast<lfs_ssize_t>(n);
        }
        bool close() {
            if (!open) return false;
            open=false;
            return !lfs_file_close(fs,&file);
        }
    };

    Read stat(Path p, size_t& n) {
        if (!fs) return Read::Error;
        lfs_info info;
        const int rc=lfs_stat(fs,path(p),&info);
        if (rc==LFS_ERR_NOENT) return Read::Missing;
        if (rc || info.type!=LFS_TYPE_REG) return Read::Error;
        n=info.size;
        return Read::Present;
    }

private:
    bool measure(Path p, size_t size, Digest& out, Record* header=nullptr) {
        const size_t prefix=header ? sizeof(Record) : 0;
        if (size<prefix || size-prefix>limit) return false;
        Reader reader(fs,p);
        if (!reader.size(size) ||
            (header && !reader.read(reinterpret_cast<uint8_t*>(header),prefix))) return false;
        Hash hash;
        uint8_t bytes[chunk];
        for (size_t left=size-prefix; left;) {
            const size_t n=left>chunk ? chunk : left;
            if (!reader.read(bytes,n) || !hash.update(bytes,n)) return false;
            left-=n;
        }
        return reader.close() && hash.finish(out);
    }

    template<class Source>
    bool create(Path p, Source& src, size_t length, const Record* header=nullptr) {
        if (!fs || length>limit) return false;
        lfs_file_t f{};
        if (lfs_file_open(fs,&f,path(p),LFS_O_WRONLY|LFS_O_CREAT|LFS_O_EXCL)) return false;
        bool ok=!header || lfs_file_write(fs,&f,header,sizeof(Record))==
                            static_cast<lfs_ssize_t>(sizeof(Record));
        uint8_t bytes[chunk];
        for (size_t left=length; ok && left;) {
            const size_t n=left>chunk ? chunk : left;
            ok=src.read(bytes,n) && lfs_file_write(fs,&f,bytes,n)==static_cast<lfs_ssize_t>(n);
            left-=n;
        }
        return !lfs_file_close(fs,&f) && ok;
    }

public:
    bool revision(Revision& out) {
        size_t n=0;
        return stat(Path::Config,n)==Read::Present && n>=2 && measure(Path::Config,n,out.config) &&
               stat(Path::Live,n)==Read::Present && measure(Path::Live,n,out.scenario);
    }

    bool seal(Record& r) {
        Hash hash;
        return hash.update(reinterpret_cast<const uint8_t*>(&r),offsetof(Record,seal)) &&
               hash.finish(r.seal);
    }

    Read record(Path p, Record& r) {
        size_t n=0;
        const Read found=stat(p,n);
        if (found!=Read::Present) return found;
        Digest payload;
        if (!measure(p,n,payload,&r) || memcmp(r.magic,"SC01",4) ||
            !(r.base.scenario==payload) || r.target==payload) return Read::Error;
        const Digest saved=r.seal;
        return seal(r) && r.seal==saved ? Read::Present : Read::Error;
    }

    bool backup(const Record& header) {
        size_t n=0;
        if (stat(Path::Live,n)!=Read::Present || n>limit) return false;
        Reader reader(fs,Path::Live);
        return reader.size(n) && create(Path::Temp,reader,n,&header) && reader.close();
    }

    template<class Source>
    bool stage(Source& src, size_t n) { return create(Path::Next,src,n); }

    bool stageBackup() {
        size_t n=0;
        if (stat(Path::Backup,n)!=Read::Present || n<sizeof(Record) ||
            n>limit+sizeof(Record)) return false;
        Reader reader(fs,Path::Backup);
        Record header;
        return reader.size(n) && reader.read(reinterpret_cast<uint8_t*>(&header),sizeof(header)) &&
               stage(reader,n-sizeof(header)) && reader.close();
    }

    bool staged(const Digest& expected) {
        size_t n=0;
        Digest actual;
        return stat(Path::Next,n)==Read::Present && measure(Path::Next,n,actual) &&
               actual==expected;
    }
    bool publishBackup() { return fs && !lfs_rename(fs,path(Path::Temp),path(Path::Backup)); }
    bool install() { return fs && !lfs_rename(fs,path(Path::Next),path(Path::Live)); }
    bool discard(Path p) {
        return fs && (p==Path::Temp || p==Path::Next) && !lfs_remove(fs,path(p));
    }
};

#ifdef ESP8266
struct ScenarioSha256 {
    br_sha256_context ctx;
    ScenarioSha256() { br_sha256_init(&ctx); }
    bool update(const uint8_t* bytes, size_t n) { br_sha256_update(&ctx,bytes,n); return true; }
    bool finish(Digest& digest) { br_sha256_out(&ctx,digest.bytes); return true; }
};
#endif

}}  // namespace iotm_rpc::scenario
