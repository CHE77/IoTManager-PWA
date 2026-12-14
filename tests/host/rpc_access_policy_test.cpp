#include "RpcAccessPolicy.h"
#include <cassert>
#include <iostream>
using namespace iotm_rpc;

int main() {
    Context c;
    assert(authorize(Operation::Rename, c) == Result::Disabled);
    c.localOptIn = true;
    assert(authorize(Operation::Rename, c) == Result::Unauthorized);
    c.authenticated = true;
    assert(authorize(Operation::Rename, c) == Result::Unauthorized);
    c.privateChannel = true;
    assert(authorize(Operation::Rename, c) == Result::Unauthorized);
    c.deviceAndPrincipalBound = true;
    assert(authorize(Operation::Rename, c) == Result::InvalidRequest);
    c.validEnvelope = true;
    assert(authorize(Operation::Rename, c) == Result::Expired);
    c.liveLease = true;
    assert(authorize(Operation::Rename, c) == Result::Replay);
    c.freshRequest = true;
    assert(authorize(Operation::Capabilities, c) == Result::Unauthorized);
    c.readScope = true;
    assert(authorize(Operation::Capabilities, c) == Result::Allow);
    assert(authorize(Operation::Rename, c) == Result::Unauthorized);
    c.adminScope = true;
    assert(authorize(Operation::Rename, c) == Result::Unsupported);
    c.writerReady = true;
    c.writerBusy = true;
    assert(authorize(Operation::Rename, c) == Result::Busy);
    c.writerBusy = false;
    assert(authorize(Operation::Rename, c) == Result::RevisionConflict);
    c.revisionMatches = true;
    assert(authorize(Operation::Rename, c) == Result::Allow);
    assert(authorize(Operation::Unknown, c) == Result::Unsupported);
    std::cout << "15 policy assertions passed\n";
}
