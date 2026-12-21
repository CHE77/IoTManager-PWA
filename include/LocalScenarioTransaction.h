#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>

// J1 storage only. No command handler, parser, activation or network authority.
// Caller must serialize ALL writers of config, scenario and the reserved paths.
namespace iotm_rpc { namespace scenario {
constexpr size_t limit = 512u * 1024u;
constexpr size_t chunk = 256;
enum class Path { Live, Config, Backup, Temp, Next };
enum class Read { Missing, Present, Error };
enum class Boot { Ready, Aborted, Blocked };
enum class Result { Stored, Unchanged, Conflict, Rejected, Blocked, Unknown };

struct Digest {
    uint8_t bytes[32];
    bool operator==(const Digest& b) const { return !memcmp(bytes,b.bytes,sizeof(bytes)); }
};
struct Revision {
    Digest config, scenario;
    bool operator==(const Revision& b) const { return config==b.config && scenario==b.scenario; }
};

// Fixed byte format, no native integers. The payload following this header
// must hash to base.scenario. The seal covers all bytes before seal itself.
struct Record {
    uint8_t magic[4];
    Revision base;
    Digest target, seal;
};
static_assert(sizeof(Record)==132,"scenario record must be byte packed");

class Transaction {
    enum class State { Fresh, Busy, Ready, Blocked };
    State state = State::Fresh;
    Revision current{};

    template<class Store>
    static bool clean(Store& s) {
        size_t n;
        return s.stat(Path::Temp,n)==Read::Missing && s.stat(Path::Next,n)==Read::Missing;
    }

    template<class Store>
    static bool matches(Store& s, const Revision& expected) {
        Revision actual;
        return s.revision(actual) && actual==expected;
    }

    template<class Store>
    static bool verified(Store& s, Path path, const Record& expected) {
        Record actual;
        return s.record(path,actual)==Read::Present && actual.seal==expected.seal;
    }

    // After any uncertain mutation require a fresh boot inspection. The
    // stage is never a decision, even if all bytes match the proposed file.
    template<class Store, class Source, class Check>
    Result apply(Store& s, const Revision& expected, const Digest& target,
                 Source* input, size_t length, Check& approved) {
        if (state!=State::Ready) return Result::Blocked;
        if (!(current==expected)) return Result::Conflict;
        state=State::Busy;
        const Result result=run(s,expected,target,input,length,approved);
        state=(result==Result::Unknown || result==Result::Blocked) ? State::Blocked : State::Ready;
        return result;
    }

    template<class Store, class Source, class Check>
    Result run(Store& s, const Revision& expected, const Digest& target,
               Source* input, size_t length, Check& approved) {
        if (!clean(s)) return Result::Blocked;
        Revision live;
        if (!s.revision(live)) return Result::Blocked;
        if (!(live==expected)) return Result::Conflict;
        Record previous;
        const Read found=s.record(Path::Backup,previous);
        if (found==Read::Error || (found==Read::Present &&
            !(live.scenario==previous.target) && !(live.scenario==previous.base.scenario)))
            return Result::Blocked;
        if (target==live.scenario) return Result::Unchanged;

        Record prepared;
        if (input) {
            if (!length || length>limit) return Result::Rejected;
            prepared=Record{{'S','C','0','1'},live,target,{}};
            if (!s.seal(prepared) || !s.backup(prepared) ||
                !verified(s,Path::Temp,prepared)) return Result::Blocked;
            if (!s.stage(*input,length)) return Result::Blocked;
        } else {
            if (found!=Read::Present || !(previous.target==live.scenario) ||
                !(previous.base.config==live.config) || !(previous.base.scenario==target))
                return Result::Conflict;
            prepared=previous;
            if (!s.stageBackup()) return Result::Blocked;
        }
        const Revision next{live.config,target};
        if (!s.staged(target)) return Result::Blocked;
        // Validation and local authority must refer to the exact staged file.
        if (!approved(next)) {
            if (!s.discard(Path::Next) || (input && !s.discard(Path::Temp)))
                return Result::Blocked;
            return Result::Rejected;
        }
        if (!matches(s,live) || !s.staged(target)) return Result::Blocked;
        if (input && (!verified(s,Path::Temp,prepared) || !s.publishBackup()))
            return Result::Blocked;
        if (!verified(s,Path::Backup,prepared) || !matches(s,live))
            return Result::Blocked;

        // Only the atomic replacement of Live commits the new bytes.
        if (!s.install() || !matches(s,next) || !clean(s) ||
            !verified(s,Path::Backup,prepared)) return Result::Unknown;
        current=next;
        return Result::Stored;
    }

public:
    Transaction() = default;
    Transaction(const Transaction&)=delete;
    Transaction& operator=(const Transaction&)=delete;
    bool available() const { return state==State::Ready; }
    bool snapshot(Revision& out) const {
        if (!available()) return false;
        out=current;
        return true;
    }
    template<class Store>
    bool consistent(Store& s) const {
        return available() && clean(s) && matches(s,current);
    }

    template<class Store>
    Boot boot(Store& s) {
        if (state!=State::Fresh) return Boot::Blocked;
        state=State::Blocked;
        if (!s.revision(current)) return Boot::Blocked;
        Record backup, temp;
        const Read b=s.record(Path::Backup,backup);
        if (b==Read::Error || (b==Read::Present && !(current.scenario==backup.base.scenario)
                               && !(current.scenario==backup.target))) return Boot::Blocked;
        size_t n=0;
        const Read t=s.stat(Path::Temp,n);
        if (t==Read::Error) return Boot::Blocked;
        const bool emptyTemp=t==Read::Present && n==0;
        if (t==Read::Present && !emptyTemp &&
            (s.record(Path::Temp,temp)!=Read::Present || !(temp.base==current)))
            return Boot::Blocked;
        const Read q=s.stat(Path::Next,n);
        if (q==Read::Error) return Boot::Blocked;
        if (q==Read::Present) {
            // An empty exclusive create or a complete, bound pre-commit
            // candidate may be discarded. Preserve ambiguous artifacts.
            if (emptyTemp) return Boot::Blocked;
            if (t==Read::Present) {
                if (n && !s.staged(temp.target)) return Boot::Blocked;
            } else {
                if (b!=Read::Present || !(backup.base.config==current.config))
                    return Boot::Blocked;
                const Digest& wanted=current.scenario==backup.target ?
                    backup.base.scenario : backup.target;
                if (n && !s.staged(wanted)) return Boot::Blocked;
            }
            if (!s.discard(Path::Next)) return Boot::Blocked;
        }
        if (t==Read::Present && !s.discard(Path::Temp)) return Boot::Blocked;
        if (!clean(s) || !matches(s,current)) return Boot::Blocked;
        state=State::Ready;
        return t==Read::Present || q==Read::Present ? Boot::Aborted : Boot::Ready;
    }

    template<class Store, class Source, class Check>
    Result save(Store& s, const Revision& expected, const Digest& target,
                Source& input, size_t n, Check& approved) {
        return apply(s,expected,target,&input,n,approved);
    }

    template<class Store, class Check>
    Result restore(Store& s, const Revision& expected, const Digest& target, Check& approved) {
        return apply(s,expected,target,static_cast<typename Store::Reader*>(nullptr),0,approved);
    }
};
}}  // namespace iotm_rpc::scenario
