#pragma once
#include "RpcSettingsSnapshot.h"

namespace {
// Synthetic local owner action for tests that start with an approved session.
inline iotm_rpc::Result approveRead(iotm_rpc::SettingsReadSession& session, uint32_t duration) {
    iotm_rpc::ReadConsent prompt;
    const auto status = session.prepare(duration,prompt);
    return status == iotm_rpc::Result::Allow ? session.approve(prompt) : status;
}
}
