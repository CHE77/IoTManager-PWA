#pragma once
#include "LocalSettingsMode.h"

#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
#include "RpcAccessPolicy.h"
#include "RpcSessionLease.h"
#include <stddef.h>
#include <stdint.h>

namespace iotm_rpc {

// Internal read contract only. No topic, request parser or network entry point.
// The caller must verify origin, channel, device, principal and lease binding.
// Unknown delivery metadata (including an unavailable retain bit) fails closed.
enum class Delivery { Unknown, Retained, Live };

struct SettingsSafe {
    // 96 UTF-8 name bytes, at most doubled by JSON escaping, plus keys and offset.
    char json[224] = {};
    size_t length = 0;
    uint8_t revision[32] = {}; // SHA-256 of json[0..length), never the private file
};

// Use the cooperative settings execution context. Only Allow produces data.
// sequence comes from a verified envelope, nowMs from a trusted monotonic clock.
Result readSettingsSafe(const Context& evidence, Delivery delivery, SessionLease& lease,
                        uint64_t nowMs, uint32_t sequence, SettingsSafe& output);

} // namespace iotm_rpc
#endif
