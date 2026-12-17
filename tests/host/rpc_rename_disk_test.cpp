#include "RpcRenameTransaction.h"
#include "RpcSettingsCommit.h"
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iterator>
#include <string>
#include <unistd.h>
using namespace iotm_rpc;

// Synthetic settings fixture, not an ArduinoJson or LittleFS implementation.
// No network, device credentials or real settings files are used.
struct Disk {
    std::string live, stagePath;
    unsigned replacements=0;
    bool badStage=false, failPromote=false, badLive=false;
    bool failReadback=false;
    static const char* prefix() { return "{\"name\":\""; }
    static const char* suffix() { return "\",\"other\":42,\"enabled\":true}"; }
    static std::string fixture(const std::string& name) { return prefix()+name+suffix(); }
    static bool exists(const std::string& path) { return access(path.c_str(),F_OK)==0; }
    static std::string readFile(const std::string& path) {
        std::ifstream f(path,std::ios::binary);
        return std::string(std::istreambuf_iterator<char>(f),{});
    }
    static bool writeFile(const std::string& path,const std::string& data) {
        std::ofstream f(path,std::ios::binary|std::ios::trunc);
        f.write(data.data(),data.size()); f.close(); return bool(f);
    }
    bool liveExists() { return exists(live); }
    bool stageExists() { return exists(stagePath); }
    bool stage(const uint8_t* p,size_t n) {
        return writeFile(stagePath,std::string(reinterpret_cast<const char*>(p),n));
    }
    bool stageMatches(const uint8_t* p,size_t n) {
        return !badStage && readFile(stagePath)==std::string(reinterpret_cast<const char*>(p),n);
    }
    bool liveMatches(const uint8_t* p,size_t n) {
        return !badLive && readFile(live)==std::string(reinterpret_cast<const char*>(p),n);
    }
    void discardStage() { std::remove(stagePath.c_str()); }
    bool promote() { return !failPromote && std::rename(stagePath.c_str(),live.c_str())==0; }
    bool read(NameSnapshot& out) {
        if (failReadback && replacements) return false;
        const std::string data=readFile(live);
        const size_t a=strlen(prefix()), b=strlen(suffix());
        if (data.size()<a+b || data.compare(0,a,prefix()) ||
            data.compare(data.size()-b,b,suffix())) return false;
        const std::string name=data.substr(a,data.size()-a-b);
        if (!validDeviceName(name.data(),name.size())) return false;
        out.size=name.size(); memcpy(out.value,name.c_str(),out.size+1);
        return true;
    }
    NameCommitResult replace(const NameSnapshot& expected,const char* next,size_t n) {
        NameSnapshot current;
        if (!read(current) || !current.same(expected.value,expected.size))
            return NameCommitResult::NotCommitted;
        ++replacements;
        const std::string data=fixture(std::string(next,n));
        switch (commitSettings(*this,reinterpret_cast<const uint8_t*>(data.data()),data.size())) {
            case SettingsCommit::Committed: return NameCommitResult::Committed;
            case SettingsCommit::Unknown: return NameCommitResult::Unknown;
            case SettingsCommit::NotCommitted: return NameCommitResult::NotCommitted;
        }
        return NameCommitResult::Unknown;
    }
    void reset() {
        discardStage();
        assert(writeFile(live,fixture("old")));
        replacements=0; badStage=failPromote=badLive=failReadback=false;
    }
};

int main() {
    char pattern[]="/tmp/iotm-rename-test-XXXXXX";
    const char* path=mkdtemp(pattern); assert(path);
    Disk d; d.live=std::string(path)+"/settings.json";
    d.stagePath=std::string(path)+"/stage.tmp";
    const auto rename=[&](const char* old,const char* next) {
        return renameDeviceName(d,old,strlen(old),next,strlen(next));
    };
    const auto unchanged=[&]() { assert(Disk::readFile(d.live)==Disk::fixture("old")); };
    d.reset(); assert(rename("old","new")==RenameResult::Applied);
    assert(Disk::readFile(d.live)==Disk::fixture("new") && !d.stageExists() && d.replacements==1);
    assert(rename("old","new")==RenameResult::Conflict && d.replacements==1);
    assert(rename("new","new")==RenameResult::Unchanged && d.replacements==1);
    d.reset(); assert(rename("old","")==RenameResult::InvalidName && d.replacements==0); unchanged();
    assert(rename("stale","new")==RenameResult::Conflict && d.replacements==0); unchanged();
    assert(rename("old","old")==RenameResult::Unchanged && d.replacements==0); unchanged();
    d.reset(); d.badStage=true;
    assert(rename("old","new")==RenameResult::WriteFailed && !d.stageExists()); unchanged();
    d.reset(); d.failPromote=true;
    assert(rename("old","new")==RenameResult::OutcomeUnknown && d.stageExists()); unchanged();
    assert(rename("old","new")==RenameResult::WriteFailed); unchanged();
    assert(Disk::readFile(d.stagePath)==Disk::fixture("new"));
    d.reset(); d.badLive=true;
    assert(rename("old","new")==RenameResult::OutcomeUnknown);
    assert(Disk::readFile(d.live)==Disk::fixture("new") && !d.stageExists());
    d.reset(); d.failReadback=true;
    assert(rename("old","new")==RenameResult::OutcomeUnknown);
    assert(Disk::readFile(d.live)==Disk::fixture("new") && !d.stageExists());
    d.reset(); assert(std::remove(d.live.c_str())==0);
    assert(rename("old","new")==RenameResult::ReadError && d.replacements==0);
    assert(rmdir(path)==0);
    std::puts("12 offline rename/disk scenarios passed");
}
