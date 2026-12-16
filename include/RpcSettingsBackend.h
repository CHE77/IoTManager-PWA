#pragma once
#include "RpcRenameTransaction.h"

namespace iotm_rpc {
// Local filesystem adapter, intentionally not connected to a network or UI.
// Requires all settings writers to be excluded by the caller. The caller
// must refresh RAM settings and discovery only after a verified commit.
// Do not use until staging path isolation and recovery are integrated.
class LittleFsNameBackend {
public:
    bool read(NameSnapshot& snapshot);
    NameCommitResult replace(const NameSnapshot& expected, const char* next, size_t n);
};
} // namespace iotm_rpc
