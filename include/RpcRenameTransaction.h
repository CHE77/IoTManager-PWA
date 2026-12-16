#pragma once
#include "RpcNameValidation.h"
#include <string.h>

namespace iotm_rpc {
// A revision is the exact prior name, not proof of identity or authorization.
// The caller must already own the exclusive settings-writer lock and have
// authenticated and authorized the operation. This class has no network I/O.
enum class RenameResult { InvalidName, ReadError, Conflict, Unchanged,
                          WriteFailed, OutcomeUnknown, Applied };
enum class NameCommitResult { NotCommitted, Unknown, Committed };
struct NameSnapshot {
    char value[97] = {};
    size_t size = 0;
    bool same(const char* p, size_t n) const {
        return p && size <= 96 && n == size && memcmp(value,p,n)==0;
    }
};
// Backend contract: read() obtains a fresh durable snapshot, and replace()
// atomically preserves all other settings, comparing the expected snapshot
// under the writer lock. NotCommitted means the old settings are intact.
// Unknown requires re-reading, never blindly repeating or rolling back.
template<class Backend>
RenameResult renameDeviceName(Backend& backend, const char* expected, size_t expectedSize,
                              const char* next, size_t nextSize) {
    if (!expected || expectedSize > 96 || !validDeviceName(next,nextSize))
        return RenameResult::InvalidName;
    NameSnapshot before;
    if (!backend.read(before) || before.size > 96) return RenameResult::ReadError;
    if (!before.same(expected,expectedSize)) return RenameResult::Conflict;
    if (before.same(next,nextSize)) return RenameResult::Unchanged;
    switch (backend.replace(before,next,nextSize)) {
        case NameCommitResult::NotCommitted: return RenameResult::WriteFailed;
        case NameCommitResult::Unknown: return RenameResult::OutcomeUnknown;
        case NameCommitResult::Committed: break;
    }
    NameSnapshot after;
    if (!backend.read(after) || !after.same(next,nextSize)) return RenameResult::OutcomeUnknown;
    return RenameResult::Applied;
}
} // namespace iotm_rpc
