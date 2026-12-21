#pragma once
// Public synthetic fixtures on the pinned SDK LittleFS, never device data.
#include "LocalScenarioLittleFs.h"
#include "littlefs_volume.h"
#include <openssl/evp.h>
#include <cstdio>
#include <string>

using namespace iotm_rpc::scenario;

namespace {
struct Hash {
    EVP_MD_CTX* ctx=EVP_MD_CTX_new();
    Hash() { assert(ctx && EVP_DigestInit_ex(ctx,EVP_sha256(),nullptr)); }
    ~Hash() { EVP_MD_CTX_free(ctx); }
    bool update(const uint8_t* data,size_t n) { return EVP_DigestUpdate(ctx,data,n)==1; }
    bool finish(Digest& d) { return EVP_DigestFinal_ex(ctx,d.bytes,nullptr)==1; }
};
Digest digest(const std::string& text) {
    Digest d;
    Hash hash;
    assert(hash.update(reinterpret_cast<const uint8_t*>(text.data()),text.size()));
    assert(hash.finish(d));
    return d;
}
const std::string config=R"([{"id":"a"},{"id":"b"}])";
const std::string a="if a then b=1\r\n";
const std::string b="\xef\xbb\xbf# "+std::string(4200,'x')+"\r\nif a then b=2\r\n";
const std::string c="if a then b=3\n# "+std::string(1000,'y');
const char* live="/scenario.txt";
const char* cfg="/config.json";
inline Revision version(const std::string& text) { return Revision{digest(config),digest(text)}; }
struct Input {
    const std::string& text;
    size_t pos=0;
    explicit Input(const std::string& src):text(src) {}
    bool read(uint8_t* buf,size_t n) {
        assert(n && n<=chunk);
        if (pos+n>text.size()) return false;
        memcpy(buf,text.data()+pos,n);
        pos+=n;
        return true;
    }
};

using Disk=LittleFs<Hash>;
struct Volume : RamVolume {
    Disk disk;
    explicit Volume(const Image& image,bool fresh=false):RamVolume(image,fresh),disk(&fs) {}
    void put(const char* path,const std::string& text) {
        lfs_file_t file{};
        assert(!lfs_file_open(&fs,&file,path,LFS_O_WRONLY|LFS_O_CREAT|LFS_O_TRUNC));
        assert(lfs_file_write(&fs,&file,text.data(),text.size())==static_cast<int>(text.size()));
        assert(!lfs_file_close(&fs,&file));
    }
    std::string get(const char* path) {
        lfs_file_t file{};
        assert(!lfs_file_open(&fs,&file,path,LFS_O_RDONLY));
        const int n=lfs_file_size(&fs,&file);
        assert(n>=0);
        std::string text(n,' ');
        if (n) assert(lfs_file_read(&fs,&file,&text[0],n)==n);
        assert(!lfs_file_close(&fs,&file));
        return text;
    }
};

inline Image fresh(const std::string& text=a) {
    Volume v(Image(16*block,0xff),true);
    v.put(cfg,config);
    v.put(live,text);
    return v.chip.bytes;
}
}
