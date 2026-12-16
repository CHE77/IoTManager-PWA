#pragma once
#include <stdint.h>
#include <stddef.h>

namespace iotm_rpc {
// Local record format, not an authentication mechanism. CRC detects accidental corruption only.
struct StorageRecord {
    static constexpr size_t keyBytes = 32;
    static constexpr size_t recordBytes = 44;
    enum class State { Valid, Empty, Invalid };
    static uint32_t checksum(const uint8_t* bytes, size_t len) {
        uint32_t crc = 0xffffffffu;
        for (size_t i = 0; i < len; ++i) {
            crc ^= bytes[i];
            for (unsigned bit = 0; bit < 8; ++bit)
                crc = (crc >> 1) ^ (0xedb88320u & (0u - (crc & 1u)));
        }
        return ~crc;
    }
    static bool uniform(const uint8_t* p, size_t n, uint8_t value) {
        for (size_t i = 0; i < n; ++i) if (p[i] != value) return false;
        return true;
    }
    static State inspect(const uint8_t* p, size_t n) {
        if (!p || n != recordBytes) return State::Invalid;
        if (uniform(p, n, 0xff)) return State::Empty;
        if (p[0] != 'I' || p[1] != 'R' || p[2] != 'P' || p[3] != 'C' ||
            p[4] != 1 || p[5] != keyBytes || p[6] != 0 || p[7] != 0)
            return State::Invalid;
        if (uniform(p + 8, keyBytes, 0) || uniform(p + 8, keyBytes, 0xff))
            return State::Invalid;
        uint32_t stored = 0;
        for (unsigned i = 0; i < 4; ++i) stored |= uint32_t(p[40+i]) << (8*i);
        return stored == checksum(p, 40) ? State::Valid : State::Invalid;
    }
};
} // namespace iotm_rpc
