#include "RpcStorageRecord.h"
#include <cassert>
#include <cstring>
#include <iostream>
using R = iotm_rpc::StorageRecord;
int main() {
    uint8_t p[R::recordBytes];
    memset(p, 0xff, sizeof(p));
    assert(R::inspect(p, sizeof(p)) == R::State::Empty);
    assert(R::inspect(nullptr, sizeof(p)) == R::State::Invalid);
    assert(R::inspect(p, sizeof(p)-1) == R::State::Invalid);
    memset(p, 0, sizeof(p));
    assert(R::inspect(p, sizeof(p)) == R::State::Invalid);
    const uint8_t header[] = {'I','R','P','C',1,32,0,0};
    memcpy(p, header, sizeof(header));
    auto seal = [&]() { uint32_t c = R::checksum(p, 40); for(unsigned i=0;i<4;++i) p[40+i]=uint8_t(c>>(8*i)); };
    seal();
    assert(R::inspect(p, sizeof(p)) == R::State::Invalid);
    memset(p+8, 0xff, 32); seal();
    assert(R::inspect(p, sizeof(p)) == R::State::Invalid);
    for (unsigned i=0;i<32;++i) p[8+i]=uint8_t(i);
    seal();
    assert(R::inspect(p, sizeof(p)) == R::State::Valid);
    p[4]=2; seal();
    assert(R::inspect(p, sizeof(p)) == R::State::Invalid);
    p[4]=1; p[6]=1; seal();
    assert(R::inspect(p, sizeof(p)) == R::State::Invalid);
    p[6]=0; seal();
    for (size_t i=0;i<sizeof(p);++i) { p[i]^=1; assert(R::inspect(p,sizeof(p))==R::State::Invalid); p[i]^=1; }
    assert(R::inspect(p, sizeof(p)) == R::State::Valid);
    assert(R::checksum(reinterpret_cast<const uint8_t*>("123456789"), 9) == 0xcbf43926u);
    std::cout << "Storage record checks passed (including 44 single-byte mutations)\n";
}
