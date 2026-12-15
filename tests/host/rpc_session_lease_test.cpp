#include "RpcSessionLease.h"
#include <cassert>
#include <iostream>
using iotm_rpc::SessionLease;
using R = SessionLease::Result;

int main() {
    SessionLease lease;
    assert(lease.consume(0, 1) == R::Closed);
    assert(!lease.open(0, 0));
    assert(!lease.open(0, 60001));
    assert(lease.open(100, 60000));
    assert(lease.consume(101, 0) == R::InvalidSequence);
    assert(lease.consume(101, 1) == R::Accepted);
    assert(lease.consume(102, 1) == R::Replay);
    assert(lease.consume(103, 3) == R::Accepted);
    assert(lease.consume(104, 2) == R::Replay);
    assert(lease.consume(60099, 4) == R::Accepted);
    assert(lease.consume(60100, 5) == R::Expired);
    assert(lease.consume(60101, 6) == R::Closed);
    assert(lease.open(100000, 1000));
    assert(lease.consume(100010, 1) == R::Accepted);
    assert(lease.consume(100009, 2) == R::ClockError);
    assert(lease.consume(100020, 3) == R::Closed);
    assert(lease.open(4294967290ULL, 1000));
    assert(lease.consume(4294967300ULL, 1) == R::Accepted);
    assert(lease.consume(4294967310ULL, UINT32_MAX) == R::Accepted);
    assert(lease.consume(4294967320ULL, 1) == R::Replay);
    lease.close();
    assert(lease.consume(4294967330ULL, 2) == R::Closed);
    assert(lease.open(4294967340ULL, 1000));
    assert(lease.consume(4294967341ULL, 1) == R::Accepted);
    assert(!lease.open(4294967342ULL, 0));
    assert(lease.consume(4294967343ULL, 2) == R::Closed);
    std::cout << "25 lease assertions passed\n";
}
