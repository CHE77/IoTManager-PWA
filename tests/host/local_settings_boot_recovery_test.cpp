#include "LocalSettingsBootRecovery.h"
#include "LocalSettingsWriteGate.h"
#include <cassert>
#include <cstdio>
using namespace iotm_rpc;
using Snapshot = LocalSettingsSnapshot;
using Recovery = LocalSettingsRecovery;

int main() {
    const Snapshot snapshots[] = {Snapshot::NotFound,Snapshot::JsonObject,
                                  Snapshot::Rejected,Snapshot::Unchecked};
    unsigned cases = 0;
    for (auto live : snapshots) {
        for (auto stage : snapshots) {
            LocalSettingsBootRecovery boot;
            assert(!boot.checked() && !boot.writesAllowed());
            boot.observe(true,live,stage);
            const bool ready = live==Snapshot::JsonObject && stage==Snapshot::NotFound;
            assert(boot.checked() && boot.writesAllowed()==ready);
            assert(boot.state()==(ready ? Recovery::Ready :
                live!=Snapshot::JsonObject ? Recovery::LiveReviewRequired :
                Recovery::StageReviewRequired));
            // Re-inspection cannot silently release an unresolved boot.
            boot.observe(true,Snapshot::JsonObject,Snapshot::NotFound);
            assert(boot.writesAllowed()==ready);
            ++cases;

            LocalSettingsBootRecovery unmounted;
            unmounted.observe(false,live,stage);
            assert(unmounted.checked() && !unmounted.writesAllowed());
            assert(unmounted.state()==Recovery::FilesystemUnavailable);
            ++cases;
        }
    }
    {
        // A ready boot never cancels an uncertain runtime write.
        LocalSettingsBootRecovery boot;
        LocalSettingsWriteGate gate;
        boot.observe(true,Snapshot::JsonObject,Snapshot::NotFound);
        LocalSettingsWriteGate::Lease first(gate);
        assert(first.acquired());
        first.finish(SettingsCommit::Unknown);
        assert(boot.writesAllowed() && gate.recoveryRequired() && !gate.available());
        LocalSettingsWriteGate::Lease retry(gate);
        assert(!retry.acquired());
        ++cases;
    }
    std::printf("%u boot recovery policy scenarios passed\n",cases);
}
