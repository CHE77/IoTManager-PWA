#include "RpcStorageFixture.h"
#include <cassert>
#include <cstring>
#include <iostream>
using namespace iotm_rpc::storage_fixture;
int main() {
    uint8_t storage[sectorBytes];
    memset(storage, 0xff, sizeof(storage));
    unsigned writes = 0;
    bool readFail = false, writeFail = false, badWrite = false;
    auto read = [&](size_t offset, uint32_t* dest, size_t size) {
        if (readFail) return false;
        memcpy(dest, storage + offset, size);
        return true;
    };
    auto write = [&](const uint32_t* data, size_t size) {
        ++writes;
        if (writeFail) return false;
        memcpy(storage, data, size);
        if (badWrite) storage[0] ^= 1;
        return true;
    };
    assert(inspectSector(read) == State::Empty);
    assert(runSector(read, write, false) == Result::Refused && writes == 0);
    assert(runSector(read, write, true) == Result::Written && writes == 1);
    assert(inspectSector(read) == State::Present);
    assert(runSector(read, write, true) == Result::Present && writes == 1);
    storage[sectorBytes-1] = 0;
    assert(runSector(read, write, true) == Result::Refused && writes == 1);
    memset(storage, 0xff, sizeof(storage)); storage[100] = 0;
    assert(runSector(read, write, true) == Result::Refused && writes == 1);
    readFail = true;
    assert(runSector(read, write, true) == Result::ReadError && writes == 1);
    readFail = false; memset(storage, 0xff, sizeof(storage)); writeFail = true;
    assert(runSector(read, write, true) == Result::WriteError && writes == 2);
    writeFail = false; badWrite = true;
    assert(runSector(read, write, true) == Result::VerifyError && writes == 3);
    assert(runSector(read, write, true) == Result::Refused && writes == 3);
    assert(matches(words(), bytes));
    assert(!matches(words(), bytes-1));
    assert(!matches(nullptr, bytes));
    std::cout << "14 fixture checks passed\n";
}
