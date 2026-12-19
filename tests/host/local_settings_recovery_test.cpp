#include "LocalSettingsRecovery.h"
#include <openssl/sha.h>
#include <cassert>
#include <cstdio>
#include <map>
#include <string>
using namespace iotm_rpc;
using namespace iotm_rpc::recovery;

namespace {
using Files = std::map<Path,std::string>;
const std::string a = R"({"name":"first"})", b = R"({"name":"second"})", c = R"({"name":"third"})";
struct Stop {};
struct Disk {
    Files files;
    int step=0, cut=0, fail=0, writes=0;
    bool legacy=false;
    explicit Disk(const Files& initial): files(initial) {}
    bool point() {
        if (++step == cut) throw Stop{};
        return step != fail;
    }
    bool isolated() { return point() && !legacy; }
    bool valid(const uint8_t* data,size_t n) {
        const std::string v(reinterpret_cast<const char*>(data),n);
        return point() && (v==a || v==b || v==c);
    }
    bool hash(const uint8_t* data,size_t n,Digest& d) {
        return point() && SHA256(data,n,d.bytes);
    }
    Read read(Path p,uint8_t* out,size_t capacity,size_t& n) {
        if (!point()) return Read::Error;
        if (!files.count(p)) return Read::Missing;
        const auto& bytes=files.at(p);
        n=bytes.size();
        if (n>capacity) return Read::Error;
        memcpy(out,bytes.data(),n);
        return point() ? Read::Present : Read::Error;
    }
    bool create(Path p,const uint8_t* data,size_t n) {
        assert(p==Path::Next && !files.count(p));
        if (!point()) return false;
        ++writes;
        auto& f=files[p];
        for (size_t i=0;i<n;++i) {
            if (!point()) return false; // no space or interruption at any byte
            f.push_back(static_cast<char>(data[i]));
        }
        return point();
    }
    bool replace(Path from,Path to) {
        assert(from==Path::Next && to!=from && files.count(from));
        if (!point()) return false;
        ++writes;
        files[to]=files.at(from);
        files.erase(from);
        return point(); // persisted but acknowledgment lost
    }
    bool removeNext() {
        assert(files.count(Path::Next));
        if (!point()) return false;
        ++writes;
        files.erase(Path::Next);
        return point();
    }
};

Digest digest(const std::string& bytes) {
    Digest d;
    SHA256(reinterpret_cast<const uint8_t*>(bytes.data()),bytes.size(),d.bytes);
    return d;
}
SettingsCommit save(Disk& d,const std::string& old,const std::string& next) {
    bool changed=false;
    auto active=digest(old);
    auto result=Recovery{}.save(d,reinterpret_cast<const uint8_t*>(next.data()),next.size(),active,changed);
    assert(changed==(result==SettingsCommit::Committed && old!=next));
    assert(active==digest(changed?next:old));
    return result;
}
Boot boot(Disk& d) {
    Digest active;
    const auto state=Recovery{}.boot(d,active);
    if (state!=Boot::Manual) assert(active==digest(d.files.at(Path::Live)));
    return state;
}
unsigned scenarios=0;
void preserve(const Files& files,Boot expected=Boot::Manual) {
    Disk d(files);
    assert(boot(d)==expected && !d.writes && d.files==files);
    ++scenarios;
}
void stable(const Files& files,const std::string& expected) {
    Disk d(files);
    const Boot first=boot(d);
    assert(d.files.at(Path::Live)==expected);
    if (first==Boot::ReadOnly) {
        assert(!d.writes && files==d.files && files.count(Path::Next));
    } else assert(!d.files.count(Path::Next));
    Disk again(d.files);
    assert(boot(again)==(first==Boot::ReadOnly?Boot::ReadOnly:Boot::Ready));
    assert(!again.writes && again.files==d.files);
    ++scenarios;
}

void cycle(const Files& initial,const std::string& next) {
    const auto& old=initial.at(Path::Live);
    Disk complete(initial);
    assert(save(complete,old,next)==SettingsCommit::Committed);
    const auto& decision=complete.files.at(Path::Decision);
    for (int i=1;i<=complete.step;++i) {
        for (bool crash : {true,false}) {
            Disk d(initial);
            (crash?d.cut:d.fail)=i;
            try {
                const auto result=save(d,old,next);
                assert(!crash && result!=SettingsCommit::Committed);
                if (result==SettingsCommit::NotCommitted)
                    assert(!d.files.count(Path::Decision) || d.files.at(Path::Decision)!=decision);
            } catch (Stop&) { assert(crash); }
            const bool chosen=d.files.count(Path::Decision) && d.files.at(Path::Decision)==decision;
            const auto& expected=chosen?next:old;
            assert(d.files.at(Path::Live)==old || d.files.at(Path::Live)==expected);
            stable(d.files,expected);
            Disk recovery(d.files);
            const auto outcome=boot(recovery);
            if (chosen) assert(outcome!=Boot::Manual);
            if (!recovery.writes) continue;
            for (int j=1;j<=recovery.step;++j) {
                for (bool interrupt : {true,false}) {
                    Disk repeat(d.files);
                    (interrupt?repeat.cut:repeat.fail)=j;
                    try { boot(repeat); } catch (Stop&) { assert(interrupt); }
                    stable(repeat.files,expected);
                }
            }
        }
    }
}
}

int main() {
    const Files initial{{Path::Live,a}};
    cycle(initial,b);
    Disk good(initial);
    assert(save(good,a,b)==SettingsCommit::Committed);
    cycle(good.files,c);
    const auto record=good.files.at(Path::Decision);
    Disk noop(good.files);
    assert(save(noop,b,b)==SettingsCommit::Committed && !noop.writes);
    assert(save(noop,a,c)==SettingsCommit::NotCommitted && !noop.writes);
    assert(save(noop,b,"{}")==SettingsCommit::NotCommitted && !noop.writes);
    Disk legacy(good.files);
    legacy.legacy=true;
    assert(boot(legacy)==Boot::Manual && !legacy.writes);
    preserve({});
    preserve({{Path::Live,a},{Path::Next,b}},Boot::ReadOnly);
    preserve({{Path::Live,b},{Path::Next,record}},Boot::ReadOnly);
    preserve({{Path::Live,c},{Path::Decision,record}});
    preserve({{Path::Live,a},{Path::Decision,record},{Path::Next,c}});
    preserve({{Path::Live,a},{Path::Decision,std::string(4165,'a')}});
    for (size_t i=0;i<record.size();++i) {
        auto damaged=record; damaged[i]^=1;
        preserve({{Path::Live,a},{Path::Decision,damaged}});
    }
    Disk missing({{Path::Decision,record}});
    assert(boot(missing)==Boot::Replayed && missing.files==good.files);
    Disk prepared({{Path::Live,a},{Path::Next,record}});
    assert(boot(prepared)==Boot::Aborted && prepared.files==initial);
    std::printf("%u interruption, replay and preservation checks passed\n",scenarios);
}
