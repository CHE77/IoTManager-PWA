#pragma once
#include "RpcSettingsCommit.h"
#include <string.h>

namespace iotm_rpc { namespace recovery {

// One cooperative writer. The only durable commit point is an atomic
// Next -> Decision rename. Live remains readable throughout replacement.
enum class Path { Live, Next, Decision };
enum class Read { Missing, Present, Error };
enum class Boot { Ready, Aborted, Replayed, ReadOnly, Manual };

struct Digest {
    uint8_t bytes[32];
    bool operator==(const Digest& other) const {
        return memcmp(bytes,other.bytes,sizeof(bytes)) == 0;
    }
};

// Wire format: "IOT2", previous SHA-256, exact new JSON bytes, SHA-256 of
// everything preceding the trailer. Length is derived from the bounded file.
// Digests detect accidental damage, they do not authenticate local writers.
class Recovery {
    static constexpr size_t header = 4 + sizeof(Digest);
    static constexpr size_t overhead = header + sizeof(Digest);
    static constexpr size_t limit = 4096;
    uint8_t data[limit + overhead];
    size_t size = 0;

    template<class Store>
    Read load(Store& s, Path path) {
        size = 0;
        return s.read(path,data,sizeof(data),size);
    }

    template<class Store>
    bool record(Store& s, Digest& previous, Digest& target) {
        Digest check;
        if (size <= overhead || size > sizeof(data) || memcmp(data,"IOT2",4) ||
            !s.hash(data,size-sizeof(check),check) ||
            memcmp(check.bytes,data+size-sizeof(check),sizeof(check))) return false;
        memcpy(previous.bytes,data+4,sizeof(previous));
        return s.hash(data+header,size-overhead,target) && !(target == previous);
    }

    template<class Store>
    bool matches(Store& s, Path path, const Digest& expected, size_t n) {
        Digest actual;
        return load(s,path) == Read::Present && size == n &&
               s.hash(data,size,actual) && actual == expected;
    }

    // The sealed decision stays intact even after successful installation.
    // An interrupted replay is safe to run again. Never rename a partial file.
    template<class Store>
    bool install(Store& s, const Digest& target, bool staged) {
        const size_t n = size-overhead;
        if (!staged && !s.create(Path::Next,data+header,n)) return false;
        return matches(s,Path::Next,target,n) && s.replace(Path::Next,Path::Live) &&
               matches(s,Path::Live,target,n);
    }

public:
    ~Recovery() {
        volatile uint8_t* p = data;
        for (size_t i=0; i<sizeof(data); ++i) p[i]=0;
    }

    template<class Store>
    Boot boot(Store& s, Digest& active) {
        if (!s.isolated()) return Boot::Manual;
        const Read live = load(s,Path::Live);
        if (live == Read::Error) return Boot::Manual;
        const bool present = live == Read::Present;
        if (present && (!size || size > limit || !s.valid(data,size) ||
                        !s.hash(data,size,active))) return Boot::Manual;

        const Read next = load(s,Path::Next);
        if (next == Read::Error) return Boot::Manual;
        const bool staged = next == Read::Present;
        const size_t stagedSize = size;
        Digest stagedHash, base, proposed;
        if (staged && !s.hash(data,size,stagedHash)) return Boot::Manual;
        const bool prepared = staged && present && record(s,base,proposed) &&
                              base == active && s.valid(data+header,size-overhead);

        const Read decision = load(s,Path::Decision);
        Digest previous, target;
        if (decision == Read::Error) return Boot::Manual;
        if (decision == Read::Present) {
            if (!record(s,previous,target) || !s.valid(data+header,size-overhead))
                return Boot::Manual;
            if (!present || !(active == target)) {
                if (present && !(active == previous)) return Boot::Manual;
                // Only an exact prefix of this committed generation belongs to replay.
                const size_t n = size-overhead;
                if (staged) {
                    Digest prefix;
                    if (stagedSize > n || !s.hash(data+header,stagedSize,prefix) ||
                        !(prefix == stagedHash)) return Boot::Manual;
                    if (stagedSize < n && !s.removeNext()) return Boot::Manual;
                }
                if (!install(s,target,staged && stagedSize == n)) return Boot::Manual;
                active = target;
                return Boot::Replayed;
            }
        }
        if (!present) return Boot::Manual;
        if (!staged) return Boot::Ready;
        // A complete, bound envelope still in Next never reached the decision.
        // Preserve legacy stages, damaged envelopes and unrelated files.
        // Exclusive create can leave a zero-byte entry before the first sync.
        // The adapter verifies its length independently by stat and open.
        if (stagedSize && !prepared) return Boot::ReadOnly;
        return s.removeNext() ? Boot::Aborted : Boot::Manual;
    }

    template<class Store>
    SettingsCommit save(Store& s, const uint8_t* bytes, size_t n, Digest& active, bool& changed) {
        changed = false;
        if (!bytes || !n || n > limit || !s.isolated() ||
            load(s,Path::Next) != Read::Missing) return SettingsCommit::NotCommitted;
        Digest old, target;
        if (load(s,Path::Live) != Read::Present || !size || size > limit ||
            !s.hash(data,size,old) || !(old == active)) return SettingsCommit::NotCommitted;
        const bool same = n == size && !memcmp(bytes,data,n);
        const Read decision = load(s,Path::Decision);
        Digest prior, current;
        if (decision == Read::Error || (decision == Read::Present &&
            (!record(s,prior,current) || !(current == active)))) return SettingsCommit::NotCommitted;
        if (same) return SettingsCommit::Committed;
        if (!s.valid(bytes,n) || !s.hash(bytes,n,target) || target == old)
            return SettingsCommit::NotCommitted;

        memcpy(data,"IOT2",4);
        memcpy(data+4,old.bytes,sizeof(old));
        memcpy(data+header,bytes,n);
        Digest check, envelope;
        if (!s.hash(data,header+n,check)) return SettingsCommit::NotCommitted;
        memcpy(data+header+n,check.bytes,sizeof(check));
        if (!s.hash(data,overhead+n,envelope) ||
            !s.create(Path::Next,data,overhead+n) ||
            !matches(s,Path::Next,envelope,overhead+n)) return SettingsCommit::NotCommitted;

        // From this point onward a negative return cannot rule out a commit.
        if (!s.replace(Path::Next,Path::Decision) ||
            !matches(s,Path::Decision,envelope,overhead+n) ||
            !install(s,target,false)) return SettingsCommit::Unknown;
        changed = true;
        active = target;
        return SettingsCommit::Committed;
    }
};

}} // namespace iotm_rpc::recovery
