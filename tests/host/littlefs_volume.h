#pragma once
// Shared synthetic flash device for LittleFS remount and interruption tests.
#include <lfs.h>
#include <cassert>
#include <cstring>
#include <vector>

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
struct RamVolume {
    Flash chip;
    lfs_config cfg{};
    lfs_t fs{};
    RamVolume(const Image& image,bool fresh=false):chip(image) {
        cfg.context=&chip;
        cfg.read=readBlock; cfg.prog=program; cfg.erase=erase; cfg.sync=syncBlock;
        cfg.read_size=cfg.prog_size=cfg.cache_size=cfg.lookahead_size=64;
        cfg.block_size=block; cfg.block_count=image.size()/block; cfg.block_cycles=16;
        if (fresh) assert(!lfs_format(&fs,&cfg));
        assert(!lfs_mount(&fs,&cfg));
    }
    ~RamVolume() { assert(!lfs_unmount(&fs)); }
};
}
