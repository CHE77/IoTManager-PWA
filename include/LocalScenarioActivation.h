#pragma once
#include "LocalScenarioTransaction.h"
#include "LocalScenarioBindings.h"
#include "classes/IoTScenario.h"
#include <memory>
#include <new>

#if IOTM_LOCAL_SCENARIO_J2
namespace iotm_rpc { namespace scenario {

constexpr size_t maxProgramBytes=8192;

// Read the selected J1 file once. Hash the bytes actually supplied to the
// firmware lexer, including the optional UTF-8 BOM. Never treat I/O as EOF.
template<class Store>
class StagedInput final : public CandidateInput {
    typename Store::Reader reader;
    typename Store::Hasher hash;
    uint8_t buffer[chunk];
    size_t left=0, pos=0, count=0;
    bool ok=false;
    uint8_t continuation=0, low=0x80, high=0xbf;
    bool validByte(uint8_t c) {
        if (continuation) {
            if (c<low || c>high) return false;
            low=0x80; high=0xbf;
            --continuation;
            return true;
        }
        if (c<0x80) return c!=0;
        if (c<0xc2 || c>0xf4) return false;
        continuation=c<0xe0 ? 1 : c<0xf0 ? 2 : 3;
        if (c==0xe0) low=0xa0;
        if (c==0xed) high=0x9f;
        if (c==0xf0) low=0x90;
        if (c==0xf4) high=0x8f;
        return true;
    }
public:
    StagedInput(Store& disk,Path path):reader(disk,path) {
        ok=disk.stat(path,left)==Read::Present && left<=maxProgramBytes && reader.size(left);
    }
    int nextByte() override {
        if (!ok) return -1;
        if (pos==count) {
            if (!left) return -1;
            const bool first=!count;
            count=left<chunk ? left : chunk;
            if (!reader.read(buffer,count) || !hash.update(buffer,count)) {
                ok=false;
                return -1;
            }
            left-=count;
            pos=first && count>=3 && !memcmp(buffer,"\xef\xbb\xbf",3) ? 3 : 0;
            if (pos==count) return -1;
        }
        const uint8_t c=buffer[pos++];
        if (!validByte(c)) { ok=false; return -1; }
        return c;
    }
    bool complete(const Digest& target) {
        Digest actual;
        return ok && !continuation && !left && pos==count && reader.close() &&
               hash.finish(actual) && actual==target;
    }
};

// Single synchronous owner. The caller supplies permission and resource
// checks and excludes other writers for the entire call.
class Activation {
    template<class Store, class Check>
    static bool parse(IoTScenario& candidate,Store& disk,Path path,
                      const Revision& next,Check& approved,BindingIssue* issue) {
        std::unique_ptr<StagedInput<Store>> stream(new (std::nothrow) StagedInput<Store>(disk,path));
        if (!stream) return false;
        Bindings bindings(issue);
        candidate._bindings=&bindings;
        candidate._input=stream.get();
        candidate.parseRules();
        candidate._input=nullptr;
        candidate._bindings=nullptr;
        if (candidate._parseError || !stream->complete(next.scenario)) return false;
        stream.reset();
        return bindings.current() && approved(next) && bindings.current();
    }

    template<class Store, class Source, class Check>
    static Result update(IoTScenario& active, Transaction& tx, Store& disk,
                         const Revision& expected, const Digest& target,
                         Source* input, size_t n, Check& approved, BindingIssue* issue) {
        if (issue) *issue=BindingIssue{};
        if (active._execDepth || active._updating || active._pendingFileName.length() ||
            active.file || !tx.available()) return Result::Blocked;
        std::unique_ptr<IoTScenario> candidate(new (std::nothrow) IoTScenario);
        if (!candidate) return Result::Blocked;
        active._updating=true;
        auto validate=[&](const Revision& next) {
            return parse(*candidate,disk,Path::Next,next,approved,issue) &&
                   !active._execDepth && !active._pendingFileName.length();
        };
        const Result result=input ? tx.save(disk,expected,target,*input,n,validate)
                                  : tx.restore(disk,expected,target,validate);
        // Swapping the index cannot allocate. Candidate now owns the old roots.
        // A rejected, uncertain or unchanged write never replaces the live tree.
        if (result==Result::Stored) active._ifs.swap(candidate->_ifs);
        candidate.reset();
        active._updating=false;
        active.reloadPending();
        return result;
    }

public:
    // Only the installed file may populate the initial dispatch index.
    template<class Store>
    static bool start(IoTScenario& active,Transaction& tx,Store& disk,BindingIssue* issue) {
        Revision installed;
        if (issue) *issue=BindingIssue{};
        if (active._execDepth || active._updating || active._pendingFileName.length() ||
            active.file || !active._ifs.empty() || !tx.snapshot(installed)) return false;
        std::unique_ptr<IoTScenario> candidate(new (std::nothrow) IoTScenario);
        if (!candidate) return false;
        active._updating=true;
        auto verify=[&](const Revision&) { return tx.consistent(disk); };
        const bool valid=parse(*candidate,disk,Path::Live,installed,verify,issue) &&
                         !active._pendingFileName.length() && !active._execDepth;
        if (valid) active._ifs.swap(candidate->_ifs);
        active._updating=false;
        return valid;
    }

    template<class Store, class Source, class Check>
    static Result save(IoTScenario& active, Transaction& tx, Store& disk,
                       const Revision& expected, const Digest& target,
                       Source& input, size_t n, Check& approved, BindingIssue* issue=nullptr) {
        return update(active,tx,disk,expected,target,&input,n,approved,issue);
    }

    template<class Store, class Check>
    static Result restore(IoTScenario& active, Transaction& tx, Store& disk,
                          const Revision& expected, const Digest& target, Check& approved, BindingIssue* issue=nullptr) {
        return update(active,tx,disk,expected,target,
                      static_cast<typename Store::Reader*>(nullptr),0,approved,issue);
    }
};
}}  // namespace iotm_rpc::scenario
#endif
