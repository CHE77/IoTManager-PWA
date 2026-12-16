#pragma once
#include <stdint.h>

namespace iotm_rpc {
// Eligibility check only. No flash access, reservation or key enrollment.
inline bool eligibleEsp8266Layout(uint32_t configuredBytes, uint32_t physicalBytes,
                                  uint32_t fsStart, uint32_t fsEnd,
                                  uint32_t eepromStart) {
    return configuredBytes == 0x400000u && physicalBytes == 0x400000u &&
           fsStart == 0x40500000u && fsEnd == 0x405fa000u &&
           eepromStart == 0x405fb000u;
}

inline bool eligibleEsp32Nvs(uint32_t offset, uint32_t bytes) {
    // The currently tested standard ESP32 4 MB partition table.
    return offset == 0x9000u && bytes == 0x5000u;
}
} // namespace iotm_rpc
