// Exercise the SDK's LittleFS metadata and rename behavior on a RAM block
// device. Snapshots represent stops in program/erase, never physical uploads.
#include "LocalSettingsRecovery.h"
#include <lfs.h>
#include <openssl/sha.h>
#include <cassert>
#include <cstdio>
#include <string>
#include <vector>

using namespace iotm_rpc;
using namespace iotm_rpc::recovery;

namespace {
using Image = std::vector<uint8_t>;
constexpr size_t block = 4096;
struct Flash {
    Image bytes;
    std::vector<Image>* snapshots = nullptr;
    explicit Flash(const Image& img): bytes(img) {}
    void capture() { if (snapshots) snapshots->push_back(bytes); }
};
Flash& flash(const lfs_config* cfg) { return *static_cast<Flash*>(cfg->context); }
int readBlock(const lfs_config* cfg,lfs_block_t b,lfs_off_t off,void* p,lfs_size_t n) {
    memcpy(p,&flash(cfg).bytes.at(b*block+off),n);
    return 0;
}
int program(const lfs_config* cfg,lfs_block_t b,lfs_off_t off,const void* p,lfs_size_t n) {
    auto& chip=flash(cfg);
    for (size_t i=0;i<n;++i) {
        chip.bytes.at(b*block+off+i)&=static_cast<const uint8_t*>(p)[i];
        if (i+1==n/2) chip.capture();
    }
    chip.capture();
    return 0;
}
int erase(const lfs_config* cfg,lfs_block_t b) {
    auto& chip=flash(cfg);
    memset(&chip.bytes.at(b*block),0xff,block/2);
    chip.capture();
    memset(&chip.bytes.at(b*block+block/2),0xff,block/2);
    chip.capture();
    return 0;
}
int syncBlock(const lfs_config*) { return 0; }
const std::string a = R"({"name":"a"})", b = R"({"name":"b"})"+std::string(4084,' '),
                  c = R"({"name":"c"})"+std::string(3000,' ');
struct Volume {
    Flash chip;
    lfs_config cfg{};
    lfs_t fs{};
    Volume(const Image& image,bool fresh=false):chip(image) {
        cfg.context=&chip;
        cfg.read=readBlock; cfg.prog=program; cfg.erase=erase; cfg.sync=syncBlock;
        cfg.read_size=cfg.prog_size=cfg.cache_size=cfg.lookahead_size=64;
        cfg.block_size=block; cfg.block_count=image.size()/block; cfg.block_cycles=16;
        if (fresh) assert(!lfs_format(&fs,&cfg));
        assert(!lfs_mount(&fs,&cfg));
    }
    ~Volume() { assert(!lfs_unmount(&fs)); }
    static const char* path(Path p) {
        return p==Path::Live ? "/settings.json" :
               p==Path::Next ? "/.rpc-settings.next" : "/.rpc-settings.commit";
    }
    bool isolated() { return true; }
    bool valid(const uint8_t* data,size_t n) {
        std::string v(reinterpret_cast<const char*>(data),n);
        return v==a || v==b || v==c;
    }
    bool hash(const uint8_t* data,size_t n,Digest& d) {
        return SHA256(data,n,d.bytes)!=nullptr;
    }
    Read read(Path p,uint8_t* out,size_t cap,size_t& n) {
        lfs_info info;
        const int rc=lfs_stat(&fs,path(p),&info);
        if (rc==LFS_ERR_NOENT) return Read::Missing;
        if (rc || info.type!=LFS_TYPE_REG || info.size>cap) return Read::Error;
        n=info.size;
        lfs_file_t f;
        if (lfs_file_open(&fs,&f,path(p),LFS_O_RDONLY)) return Read::Error;
        const auto count=lfs_file_read(&fs,&f,out,n);
        return !lfs_file_close(&fs,&f) && count==static_cast<int>(n) ? Read::Present : Read::Error;
    }
    bool create(Path p,const uint8_t* data,size_t n) {
        lfs_file_t f;
        if (lfs_file_open(&fs,&f,path(p),LFS_O_WRONLY|LFS_O_CREAT|LFS_O_EXCL)) return false;
        const auto count=lfs_file_write(&fs,&f,data,n);
        return !lfs_file_close(&fs,&f) && count==static_cast<int>(n);
    }
    bool replace(Path from,Path to) { return !lfs_rename(&fs,path(from),path(to)); }
    bool removeNext() { return !lfs_remove(&fs,path(Path::Next)); }
    std::string get(Path p) {
        uint8_t data[4164]; size_t n=0;
        const auto result=read(p,data,sizeof(data),n);
        assert(result!=Read::Error);
        return result==Read::Missing ? "" : std::string(reinterpret_cast<char*>(data),n);
    }
};

size_t cycle(Volume& source,const std::string& target) {
    std::vector<Image> stops;
    const auto prior=source.get(Path::Live);
    const auto oldDecision=source.get(Path::Decision);
    Digest active;
    assert(Recovery{}.boot(source,active)==Boot::Ready);
    bool changed=false;
    source.chip.snapshots=&stops;
    assert(Recovery{}.save(source,reinterpret_cast<const uint8_t*>(target.data()),
                           target.size(),active,changed)==SettingsCommit::Committed);
    source.chip.snapshots=nullptr;
    const auto chosen=source.get(Path::Decision);
    assert(changed && chosen!=oldDecision && source.get(Path::Live)==target);
    unsigned recovered=0, aborted=0;
    for (const auto& image:stops) {
        Volume reboot(image);
        const auto decision=reboot.get(Path::Decision);
        assert(decision==oldDecision || decision==chosen);
        const auto& expected=decision==chosen?target:prior;
        const auto state=Recovery{}.boot(reboot,active);
        assert(state!=Boot::Manual && reboot.get(Path::Live)==expected);
        if (state==Boot::Replayed) ++recovered;
        assert(state!=Boot::ReadOnly);
        if (state==Boot::Aborted) ++aborted;
        Volume again(reboot.chip.bytes);
        assert(Recovery{}.boot(again,active)==Boot::Ready);
        assert(again.get(Path::Live)==expected && again.chip.bytes==reboot.chip.bytes);
    }
    assert(recovered>0);
    std::printf("%zu snapshots: %u replayed, %u aborted\n",
                stops.size(),recovered,aborted);
    return stops.size();
}
}

int main() {
    Volume source(Image(16*block,0xff),true);
    assert(source.create(Path::Live,reinterpret_cast<const uint8_t*>(a.data()),a.size()));
    size_t count=cycle(source,b);
    count+=cycle(source,c);
    std::printf("%zu LittleFS flash snapshots each passed two remounts\n",count);
}
