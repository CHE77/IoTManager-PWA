#include "LocalSettingsPublication.h"
#include "LocalSettingsWriteGate.h"
#include <cassert>
#include <cstdio>
#include <string>
using namespace iotm_rpc;

// Synthetic, non-secret fixtures: runtime fields are not persisted.
struct Fake {
    std::string live = "{\"timezone\":2,\"keep\":42}", temp;
    std::string ram = "{\"timezone\":2,\"runtime\":true}";
    bool missing=false, staged=false, stageFail=false, badStage=false;
    bool promoteFail=false, badReadback=false;
    unsigned promotions=0, publications=0, flashEvents=0;
    bool liveExists(){return !missing;}
    bool stageExists(){return staged;}
    bool stage(const uint8_t* p,size_t n){staged=true;temp.assign((const char*)p,n);return !stageFail;}
    bool stageMatches(const uint8_t* p,size_t n){return !badStage&&temp==std::string((const char*)p,n);}
    void discardStage(){staged=false;temp.clear();}
    bool promote(){++promotions;if(promoteFail)return false;live=temp;staged=false;return true;}
    bool liveMatches(const uint8_t* p,size_t n){return !badReadback&&live==std::string((const char*)p,n);}
    SettingsCommit run(LocalSettingsWriteGate& gate,bool identical=true) {
        LocalSettingsWriteGate::Lease lease(gate);
        if(!lease.acquired()) return SettingsCommit::NotCommitted;
        const std::string next = "{\"timezone\":3,\"keep\":42}";
        const auto outcome = persistPreparedLocalSettings(*this,
          reinterpret_cast<const uint8_t*>(next.data()),next.size(),identical,[&](bool wrote){
            assert(live==next);
            ++publications;
            if(wrote) ++flashEvents;
            ram="{\"timezone\":3,\"runtime\":true}";
          });
        lease.finish(outcome);
        return outcome;
    }
};
int main() {
    { Fake f; LocalSettingsWriteGate g;
      assert(f.run(g)==SettingsCommit::Committed);
      assert(f.live=="{\"timezone\":3,\"keep\":42}"&&f.ram=="{\"timezone\":3,\"runtime\":true}");
      assert(f.promotions==1&&f.publications==1&&f.flashEvents==1&&g.available());
      assert(f.run(g)==SettingsCommit::Committed);
      assert(f.promotions==1&&f.publications==2&&f.flashEvents==1); }
    { Fake f; LocalSettingsWriteGate g; f.stageFail=true;
      assert(f.run(g)==SettingsCommit::NotCommitted);
      assert(f.live=="{\"timezone\":2,\"keep\":42}"&&f.ram=="{\"timezone\":2,\"runtime\":true}");
      assert(!f.publications&&!f.flashEvents&&!f.promotions&&g.available()); }
    { Fake f; LocalSettingsWriteGate g; f.badStage=true;
      assert(f.run(g)==SettingsCommit::NotCommitted);
      assert(!f.staged&&!f.publications&&!f.promotions&&g.available()); }
    { Fake f; LocalSettingsWriteGate g; f.promoteFail=true;
      assert(f.run(g)==SettingsCommit::Unknown&&g.recoveryRequired());
      assert(!f.publications&&f.staged);
      f.promoteFail=false;
      assert(f.run(g)==SettingsCommit::NotCommitted&&f.promotions==1); }
    { Fake f; LocalSettingsWriteGate g; f.badReadback=true;
      assert(f.run(g)==SettingsCommit::Unknown&&g.recoveryRequired());
      assert(!f.publications&&!f.flashEvents&&f.ram=="{\"timezone\":2,\"runtime\":true}"); }
    { Fake f; LocalSettingsWriteGate g; f.staged=true; f.temp="existing";
      assert(f.run(g)==SettingsCommit::NotCommitted);
      assert(f.temp=="existing"&&!f.promotions&&!f.publications); }
    { Fake f; LocalSettingsWriteGate g; f.missing=true;
      assert(f.run(g)==SettingsCommit::NotCommitted);
      assert(!f.promotions&&!f.publications); }
    // Keep the existing full local UI save behavior when no-op suppression
    // is disabled, and never bypass an existing stage even on equal bytes.
    { Fake f; LocalSettingsWriteGate g;
      assert(f.run(g)==SettingsCommit::Committed);
      assert(f.run(g,false)==SettingsCommit::Committed);
      assert(f.promotions==2&&f.flashEvents==2); }
    { Fake f; LocalSettingsWriteGate g;
      assert(f.run(g)==SettingsCommit::Committed);
      f.staged=true; f.temp="existing";
      assert(f.run(g)==SettingsCommit::NotCommitted);
      assert(f.temp=="existing"&&f.promotions==1&&f.publications==1); }
    std::puts("9 local settings publication scenarios passed");
}
