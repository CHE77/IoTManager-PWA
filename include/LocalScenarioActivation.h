#pragma once
#include "LocalScenarioTransaction.h"
#include "LocalScenarioPreview.h"
#include "classes/IoTScenario.h"
#include <memory>
#include <new>

#if IOTM_LOCAL_SCENARIO_J2
namespace iotm_rpc { namespace scenario {

// Read the selected J1 file once. Hash the bytes actually supplied to the
// firmware lexer, including the optional UTF-8 BOM. Never treat I/O as EOF.
template<class Store>
class StagedInput final : public CandidateInput {
    typename Store::Reader reader;
    typename Store::Hasher hash;
    uint8_t buffer[chunk];
    size_t left=0, pos=0, count=0;
    bool ok=false;
    ProgramUtf8 utf8;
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
            pos=first ? leadingBom(buffer,count) : 0;
            if (pos==count) return -1;
        }
        const uint8_t c=buffer[pos++];
        if (!utf8.validByte(c)) { ok=false; return -1; }
        return c;
    }
    bool complete(const Digest& target) {
        Digest actual;
        return ok && utf8.complete() && !left && pos==count && reader.close() &&
               hash.finish(actual) && actual==target;
    }
};

// Single synchronous owner. The caller supplies permission and resource
// checks and excludes other writers for the entire call.
class Activation {
    static bool parseTree(IoTScenario& candidate,CandidateInput& input,Bindings& bindings) {
        candidate._bindings=&bindings;
        candidate._input=&input;
        candidate.parseRules();
        candidate._input=nullptr;
        candidate._bindings=nullptr;
        return !candidate._parseError;
    }

    template<class Store, class Check>
    static bool parse(IoTScenario& candidate,Store& disk,Path path,
                      const Revision& next,Check& approved,BindingIssue* issue) {
        std::unique_ptr<StagedInput<Store>> stream(new (std::nothrow) StagedInput<Store>(disk,path));
        if (!stream) return false;
        Bindings bindings(issue);
        if (!parseTree(candidate,*stream,bindings) || !stream->complete(next.scenario)) return false;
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
    // No file creation, approval callback, event dispatch or tree swap.
    template<class Store>
    static Preview preview(const IoTScenario& active,const Transaction& tx,Store& disk,
                           const Revision& expected,const Digest& target,
                           const uint8_t* bytes,size_t size) {
        Revision current;
        if (active._execDepth || active._updating || active._pendingFileName.length() ||
            active.file || !tx.snapshot(current)) return {PreviewCode::Blocked};
        if (!(current==expected)) return {PreviewCode::Conflict};
        DraftInput input(bytes,size);
        const Preview frame=input.check<typename Store::Hasher>(target);
        if (frame.code!=PreviewCode::Valid) return frame;
        if (!tx.consistent(disk)) return {PreviewCode::Storage};

        std::unique_ptr<IoTScenario> candidate(new (std::nothrow) IoTScenario);
        if (!candidate) return {PreviewCode::Resources};
        BindingIssue issue;
        Bindings bindings(&issue);
        const bool parsed=parseTree(*candidate,input,bindings);
        const int line=candidate->_tokenLine;
        const auto problem=candidate->_problem;
        candidate.reset();
        if (!tx.consistent(disk)) return {PreviewCode::Storage};
        if (problem==ParseProblem::Limit) return {PreviewCode::Limit,line};
        if (problem==ParseProblem::Memory) return {PreviewCode::Resources,line};
        if (issue.error!=BindingError::None || !bindings.current()) {
            if (issue.error==BindingError::Memory) return {PreviewCode::Resources,issue.line};
            return {PreviewCode::Binding,issue.line,issue.error};
        }
        if (!parsed || !input.complete())
            return {PreviewCode::Syntax,line,BindingError::None,problem};
        return {PreviewCode::Valid};
    }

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
