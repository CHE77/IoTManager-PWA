#include "RpcSettingsCommit.h"
#include <cassert>
#include <cstdio>
#include <string>
using namespace iotm_rpc;
struct Fake {
    std::string live="old", temp;
    bool existing=true, staged=false, stageFail=false, badStage=false;
    bool promoteFail=false, badLive=false;
    unsigned promotions=0, discards=0;
    bool liveExists(){return existing;}
    bool stageExists(){return staged;}
    bool stage(const uint8_t* p,size_t n){staged=true;temp.assign((const char*)p,n);return !stageFail;}
    bool stageMatches(const uint8_t* p,size_t n){return !badStage && temp==std::string((const char*)p,n);}
    void discardStage(){++discards;staged=false;temp.clear();}
    bool promote(){++promotions;if(promoteFail)return false;live=temp;staged=false;return true;}
    bool liveMatches(const uint8_t* p,size_t n){return !badLive && live==std::string((const char*)p,n);}
};
int main(){
    const uint8_t next[]={'n','e','w'};
    auto run=[&](Fake& f){return commitSettings(f,next,sizeof(next));};
    {Fake f;assert(run(f)==SettingsCommit::Committed);assert(f.live=="new"&&!f.staged&&f.promotions==1);}
    {Fake f;f.existing=false;assert(run(f)==SettingsCommit::NotCommitted);assert(!f.staged&&!f.promotions);}
    {Fake f;f.staged=true;f.temp="orphan";assert(run(f)==SettingsCommit::NotCommitted);assert(f.temp=="orphan"&&!f.discards&&!f.promotions);}
    {Fake f;f.stageFail=true;assert(run(f)==SettingsCommit::NotCommitted);assert(f.live=="old"&&f.discards==1&&!f.promotions);}
    {Fake f;f.badStage=true;assert(run(f)==SettingsCommit::NotCommitted);assert(f.live=="old"&&f.discards==1&&!f.promotions);}
    {Fake f;f.promoteFail=true;assert(run(f)==SettingsCommit::Unknown);assert(f.live=="old"&&f.staged&&f.promotions==1&&!f.discards);}
    {Fake f;f.badLive=true;assert(run(f)==SettingsCommit::Unknown);assert(f.live=="new"&&f.promotions==1&&!f.discards);}
    {Fake f;assert(commitSettings(f,nullptr,3)==SettingsCommit::NotCommitted);assert(commitSettings(f,next,0)==SettingsCommit::NotCommitted);assert(commitSettings(f,next,4097)==SettingsCommit::NotCommitted);assert(!f.promotions&&!f.staged);}
    std::puts("18 assertions passed");
}
