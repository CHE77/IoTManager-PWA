#pragma once
#include "LocalScenarioActivation.h"

#if IOTM_LOCAL_SCENARIO_J2
namespace iotm_rpc { namespace scenario {

// One owner per mounted volume and engine, on the synchronous firmware
// loop. The transaction and its boot decision never escape this owner.
template<class Store>
class Coordinator {
    enum class State { Fresh, Inspected, Ready, Busy, Blocked };
    State state=State::Fresh;
    Store& disk;
    IoTScenario& engine;
    Transaction tx;

    template<class Action>
    Result run(Action action,BindingIssue* issue) {
        if (issue) *issue=BindingIssue{};
        if (state!=State::Ready) return Result::Blocked;
        state=State::Busy;
        const Result result=action();
        state=tx.available()?State::Ready:State::Blocked;
        return result;
    }

public:
    Coordinator(Store& store,IoTScenario& active):disk(store),engine(active) {}
    bool revision(Revision& out) const {
        return state==State::Ready && tx.snapshot(out);
    }

    // Before module creation. Never retry an ambiguous boot in this session.
    Boot inspect() {
        if (state!=State::Fresh) return Boot::Blocked;
        state=State::Busy;
        const Boot result=tx.boot(disk);
        state=result==Boot::Blocked?State::Blocked:State::Inspected;
        return result;
    }

    // After configure(), before onInit. Neither stage nor backup is executable.
    bool start(BindingIssue* issue=nullptr) {
        if (issue) *issue=BindingIssue{};
        if (state!=State::Inspected) return false;
        state=State::Busy;
        const bool ok=Activation::start(engine,tx,disk,issue);
        state=ok?State::Ready:State::Blocked;
        return ok;
    }

    Preview preview(const Revision& expected,const Digest& target,
                    const uint8_t* bytes,size_t size) {
        if (state!=State::Ready) return {PreviewCode::Blocked};
        state=State::Busy;
        const Preview report=Activation::preview(engine,tx,disk,expected,target,bytes,size);
        // Evidence that the mounted store no longer matches the running
        // revision closes the same gate as an uncertain write.
        state=report.code==PreviewCode::Storage?State::Blocked:State::Ready;
        return report;
    }

    template<class Source,class Check>
    Result save(const Revision& expected,const Digest& target,Source& input,
                size_t size,Check& approved,BindingIssue* issue=nullptr) {
        return run([&] {
            if (size>maxProgramBytes) return Result::Rejected;
            return Activation::save(engine,tx,disk,expected,target,input,size,approved,issue);
        },issue);
    }

    template<class Check>
    Result restore(const Revision& expected,const Digest& target,Check& approved,
                   BindingIssue* issue=nullptr) {
        return run([&] {
            return Activation::restore(engine,tx,disk,expected,target,approved,issue);
        },issue);
    }
};

}}  // namespace iotm_rpc::scenario
#endif
