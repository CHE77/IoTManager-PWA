#pragma once
#include <stdint.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>

using boolean = bool;
#ifdef IOTM_MQTT_LAB_CLOCK
#include <chrono>
inline unsigned long millis() {
    using Clock = std::chrono::steady_clock;
    static const auto start = Clock::now();
    return std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now()-start).count();
}
#else
inline unsigned long millis() {
    static unsigned long ticks = 0;
    return ++ticks;
}
#endif
inline void yield() {}
inline uint8_t pgm_read_byte_near(const uint8_t* p) { return *p; }
