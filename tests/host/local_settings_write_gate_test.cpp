#include "LocalSettingsWriteGate.h"
#include <cassert>
#include <cstdio>

using namespace iotm_rpc;
using Lease = LocalSettingsWriteGate::Lease;

int main() {
    // A normal acquisition excludes another in the same execution context.
    {
        LocalSettingsWriteGate gate;
        assert(gate.available() && !gate.recoveryRequired());
        Lease first(gate);
        assert(first.acquired() && !gate.available());
        {
            Lease second(gate);
            assert(!second.acquired());
            second.finish(SettingsCommit::Committed);
        }
        assert(!gate.available() && !gate.recoveryRequired());
        first.finish(SettingsCommit::NotCommitted);
        assert(gate.available());
    }
    // Verified commit permits a subsequent local save.
    {
        LocalSettingsWriteGate gate;
        Lease first(gate);
        first.finish(SettingsCommit::Committed);
        Lease second(gate);
        assert(second.acquired());
        // Releasing a completed lease cannot affect a new writer.
        first.finish(SettingsCommit::Unknown);
        assert(!gate.available() && !gate.recoveryRequired());
        second.finish(SettingsCommit::Committed);
        assert(gate.available());
    }
    // A failed or uncertain promotion/readback blocks all subsequent saves.
    {
        LocalSettingsWriteGate gate;
        Lease writer(gate);
        writer.finish(SettingsCommit::Unknown);
        assert(gate.recoveryRequired() && !gate.available());
        Lease retry(gate);
        assert(!retry.acquired());
        retry.finish(SettingsCommit::NotCommitted);
        assert(gate.recoveryRequired());
    }
    // An acquired lease abandoned without a classified outcome fails closed.
    {
        LocalSettingsWriteGate gate;
        { Lease writer(gate); assert(writer.acquired()); }
        assert(gate.recoveryRequired());
        Lease retry(gate);
        assert(!retry.acquired());
    }
    // A known pre-write refusal releases the slot without poisoning it.
    {
        LocalSettingsWriteGate gate;
        { Lease writer(gate); writer.finish(SettingsCommit::NotCommitted); }
        assert(gate.available() && !gate.recoveryRequired());
        Lease next(gate);
        assert(next.acquired());
        next.finish(SettingsCommit::NotCommitted);
    }
    std::puts("5 local settings writer guard scenarios passed");
}
