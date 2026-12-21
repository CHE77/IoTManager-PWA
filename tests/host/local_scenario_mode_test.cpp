#include "LocalScenarioMode.h"
#include <cassert>
#include <initializer_list>

using namespace iotm_rpc::scenario;

int main() {
    for(const char* path:{"","/","config.json","/scenario.txt","//config.json/",
                          "/.scn-temp","/.scn-next","/.scn-backup","./scenario.txt",
                          "/db/../scenario.txt","/db//./../config.json"}) {
        assert(reservedWrite(path));
        assert(legacyWriteAllowed(path)==!IOTM_LOCAL_SCENARIO_J4);
    }
    for(const char* path:{"/logs/history.txt","db/series.txt","settings.json",
                          "/scenario.txt.bak","/db/config.json","/layout.json"})
        assert(!reservedWrite(path) && legacyWriteAllowed(path));
}
