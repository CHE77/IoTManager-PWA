#include "RpcSettingsCommit.h"
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iterator>
#include <string>
#include <unistd.h>
using namespace iotm_rpc;
struct Disk {
    std::string live, temp;
    bool badStage=false, badLive=false, failPromote=false;
    static bool exists(const std::string& p) { return access(p.c_str(),F_OK)==0; }
    static std::string read(const std::string& p) {
        std::ifstream f(p,std::ios::binary);
        return std::string(std::istreambuf_iterator<char>(f),{});
    }
    static bool write(const std::string& p,const uint8_t* bytes,size_t n) {
        std::ofstream f(p,std::ios::binary|std::ios::trunc);
        f.write(reinterpret_cast<const char*>(bytes),n); f.close(); return bool(f);
    }
    bool liveExists(){return exists(live);}
    bool stageExists(){return exists(temp);}
    bool stage(const uint8_t* p,size_t n){return write(temp,p,n);}
    bool stageMatches(const uint8_t* p,size_t n){return !badStage&&read(temp)==std::string(reinterpret_cast<const char*>(p),n);}
    bool liveMatches(const uint8_t* p,size_t n){return !badLive&&read(live)==std::string(reinterpret_cast<const char*>(p),n);}
    void discardStage(){std::remove(temp.c_str());}
    bool promote(){return !failPromote&&std::rename(temp.c_str(),live.c_str())==0;}
};
int main(){
    char pattern[]="/tmp/iotm-settings-test-XXXXXX";
    char* path=mkdtemp(pattern);assert(path);
    Disk d;d.live=std::string(path)+"/settings.json";d.temp=std::string(path)+"/stage.tmp";
    const std::string old=R"({"name":"old","other":42})";
    const std::string next=R"({"name":"new","other":42})";
    auto bytes=[](const std::string& s){return reinterpret_cast<const uint8_t*>(s.data());};
    auto run=[&](){return commitSettings(d,bytes(next),next.size());};
    assert(Disk::write(d.live,bytes(old),old.size()));
    d.badStage=true;assert(run()==SettingsCommit::NotCommitted);assert(Disk::read(d.live)==old&&!d.stageExists());
    d.badStage=false;d.failPromote=true;assert(run()==SettingsCommit::Unknown);assert(Disk::read(d.live)==old&&d.stageExists());
    d.failPromote=false;assert(run()==SettingsCommit::NotCommitted);assert(Disk::read(d.temp)==next);
    d.discardStage();assert(run()==SettingsCommit::Committed);assert(Disk::read(d.live)==next&&!d.stageExists());
    assert(Disk::write(d.live,bytes(old),old.size()));d.badLive=true;
    assert(run()==SettingsCommit::Unknown);assert(Disk::read(d.live)==next&&!d.stageExists());
    std::remove(d.live.c_str());assert(rmdir(path)==0);
    std::puts("POSIX file transaction: all checks passed");
}
