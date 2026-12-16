#include "RpcEnrollmentRecord.h"
#include <cassert>
#include <iostream>
#include <string>
using namespace iotm_rpc;
int main() {
    uint8_t record[StorageRecord::recordBytes];
    const std::string prefix = "ENROLL device-A ";
    const std::string key = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
    auto parse = [&](const std::string& s) { return enrollment::makeRecord(s.data(), s.size(), "device-A", record); };
    assert(parse(prefix + key));
    assert(StorageRecord::inspect(record, sizeof(record)) == StorageRecord::State::Valid);
    for (unsigned i=0; i<32; ++i) assert(record[8+i] == i);
    assert(!parse("ENROLL device-B " + key));
    assert(StorageRecord::uniform(record, sizeof(record), 0));
    assert(!parse(prefix + key + "x"));
    assert(!parse(prefix + key.substr(1)));
    assert(!parse(prefix + std::string(64, 'z')));
    assert(!parse(prefix + std::string(64, '0')));
    assert(!parse(prefix + std::string(64, 'f')));
    assert(!parse("enroll device-A " + key));
    assert(!parse(prefix + key + "\n"));
    assert(!enrollment::makeRecord(nullptr, 0, "device-A", record));
    assert(!enrollment::makeRecord(key.data(), key.size(), nullptr, record));
    std::cout << "Enrollment record tests passed\n";
}
