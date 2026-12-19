#pragma once
#include <stdint.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>

using boolean = bool;
inline unsigned long millis() {
    static unsigned long ticks = 0;
    return ++ticks;
}
inline void yield() {}
inline uint8_t pgm_read_byte_near(const uint8_t* p) { return *p; }
