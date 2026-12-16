#pragma once
#include <stdint.h>

namespace iotm_rpc {
// One pending metadata refresh; retries are bounded even on publish failure.
// All calls are made by the standard cooperative MQTT/WS loop.
class DeviceInfoRefresh {
public:
    void request() { pending_ = true; }
    bool due(uint32_t now) const {
        return pending_ && (!attempted_ || uint32_t(now - last_) >= 1000u);
    }
    void complete(uint32_t now, bool ok) {
        attempted_ = true;
        last_ = now;
        pending_ = !ok;
    }
    void published() { pending_ = false; }
private:
    bool pending_ = false;
    bool attempted_ = false;
    uint32_t last_ = 0;
};
}
