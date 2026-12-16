#include "RpcStorageLayout.h"
#include <cassert>
#include <iostream>
using namespace iotm_rpc;

int main() {
    assert(eligibleEsp8266Layout(0x400000, 0x400000, 0x40500000, 0x405fa000, 0x405fb000));
    assert(!eligibleEsp8266Layout(0x200000, 0x400000, 0x40500000, 0x405fa000, 0x405fb000));
    assert(!eligibleEsp8266Layout(0x400000, 0x800000, 0x40500000, 0x405fa000, 0x405fb000));
    assert(!eligibleEsp8266Layout(0x400000, 0x400000, 0x40400000, 0x405fa000, 0x405fb000));
    assert(!eligibleEsp8266Layout(0x400000, 0x400000, 0x40500000, 0x405fb000, 0x405fb000));
    assert(!eligibleEsp8266Layout(0x400000, 0x400000, 0x40500000, 0x405fa000, 0x405fc000));
    assert(!eligibleEsp8266Layout(0, 0, 0, 0, 0));
    assert(eligibleEsp32Nvs(0x9000, 0x5000));
    assert(!eligibleEsp32Nvs(0x9000, 0x4000));
    assert(!eligibleEsp32Nvs(0xa000, 0x5000));
    assert(!eligibleEsp32Nvs(0, 0));
    std::cout << "11 storage layout assertions passed\n";
}
