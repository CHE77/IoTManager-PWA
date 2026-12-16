#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>

namespace iotm_rpc {
namespace storage_fixture {
// Public, non-secret data. IRPT is deliberately NOT the IRPC key record marker.
inline const uint32_t* words() {
    static const uint32_t data[] = {0x54505249u, 0x00000001u, 0x5aa55aa5u,
        0x01234567u, 0x89abcdefu, 0x76543210u, 0xfedcba98u, 0x55aa55aau,
        0x13579bdfu, 0x2468ace0u, 0x31415926u};
    return data;
}
constexpr size_t bytes = 44;
constexpr size_t sectorBytes = 4096;
enum class State { Empty, Present, Occupied, ReadError };

inline bool matches(const void* data, size_t size) {
    return data && size == bytes && memcmp(data, words(), bytes) == 0;
}

template<class Reader>
State inspectSector(Reader read) {
    uint32_t block[16];
    bool empty = true, exact = true;
    for (size_t offset = 0; offset < sectorBytes; offset += sizeof(block)) {
        if (!read(offset, block, sizeof(block))) {
            volatile uint32_t* wipe = block;
            for (size_t i = 0; i < 16; ++i) wipe[i] = 0;
            return State::ReadError;
        }
        for (size_t i = 0; i < 16; ++i) {
            const size_t index = offset / 4 + i;
            const uint32_t expected = index < bytes / 4 ? words()[index] : 0xffffffffu;
            empty = empty && block[i] == 0xffffffffu;
            exact = exact && block[i] == expected;
        }
    }
    volatile uint32_t* wipe = block;
    for (size_t i = 0; i < 16; ++i) wipe[i] = 0;
    return empty ? State::Empty : exact ? State::Present : State::Occupied;
}

enum class Result { Present, Written, Refused, ReadError, WriteError, VerifyError };

// Writer accepts only the fixed fixture, no erase or caller-selected destination.
template<class Reader, class Writer>
Result runSector(Reader read, Writer write, bool allowed) {
    const State state = inspectSector(read);
    if (state == State::Present) return Result::Present;
    if (state == State::ReadError) return Result::ReadError;
    if (state != State::Empty || !allowed) return Result::Refused;
    if (!write(words(), bytes)) return Result::WriteError;
    return inspectSector(read) == State::Present ? Result::Written : Result::VerifyError;
}
} // namespace storage_fixture
} // namespace iotm_rpc
