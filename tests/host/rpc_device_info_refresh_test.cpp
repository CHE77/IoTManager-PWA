#include "RpcDeviceInfoRefresh.h"
#include <cassert>
#include <cstdio>
using iotm_rpc::DeviceInfoRefresh;
int main() {
    DeviceInfoRefresh r;
    assert(!r.due(0));
    r.request(); assert(r.due(0));
    r.complete(0,false); assert(!r.due(999)); assert(r.due(1000));
    r.complete(1000,true); assert(!r.due(2000));
    r.request(); assert(!r.due(1999)); assert(r.due(2000));
    r.published(); assert(!r.due(2000));
    r.request(); r.complete(0xffffff00u,false);
    assert(!r.due(0)); assert(r.due(744));
    r.complete(744,true); assert(!r.due(1744));
    std::puts("11 refresh assertions passed");
}
