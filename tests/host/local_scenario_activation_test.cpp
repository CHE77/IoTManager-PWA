// Exercise the real firmware lexer, parser, event index and evaluator.
#include "scenario_fixture.h"
#include "../../src/classes/IoTScenario.cpp"
#include "LocalScenarioActivation.h"

namespace {
void run(IoTScenario& active,float expected) {
    const auto before=output.writes;
    active.exec("a");
    assert(output.writes==before+1 && output.value.valD==expected);
}
void load(IoTScenario& active,const std::string& script) {
    FileFS.script=script;
    active.loadScenario(live);
}
void legacy() {
    IoTScenario active;
    // Failure after building an inner rule must discard its event pointer.
    load(active,a+"if a then {if a then b=7; if a then }");
    run(active,1);
    load(active,"if if a then b=3 then b=2");
    load(active,std::string(3000,'#')+"\n"+a);
    run(active,1);
    bool requested=false;
    onYield=[&] {
        if (requested) return;
        requested=true;
        load(active,c);
    };
    run(active,1);
    onYield=nullptr;
    assert(requested);
    run(active,3);
    std::puts("Scenario legacy dispatch, failed nested rule cleanup and deferred reload passed");
}

#if IOTM_LOCAL_SCENARIO_J2
struct Allow {
    unsigned calls=0;
    bool operator()(const Revision&){++calls;return true;}
};
template<class Store,class Check>
Result update(IoTScenario& active,Transaction& tx,Store& disk,
              const std::string& before,const std::string& after,Check& check) {
    Input input(after);
    return Activation::save(active,tx,disk,version(before),digest(after),input,after.size(),check);
}
void rejectInvalid() {
    Volume v(fresh());
    Transaction tx;
    IoTScenario active;
    load(active,a);
    assert(tx.boot(v.disk)==Boot::Ready);
    Allow allow;
    const std::vector<std::string> invalid={
        a+"#\xc0\x80",a+"#\xf0\x9f",a+"#\xed\xa0\x80",a+"#\xf4\x90\x80\x80",
        "if a b=2","if a then b=2 garbage","if a then {if a then b=3",
        "if a then {if a then b=4; if a then }","if a then b=5 else",
        "if a then b=1.2.3","if a then b=\"unfinished","if a then b.()",
        "if a then b.cmd","if a then b.cmd(3,)",a+std::string(1,'\0')+c,
        a+"if a then "+std::string(1000,'!')+"a",
        "if a then b=\""+std::string(513,'x')+"\"",
        "if "+std::string(65,'x')+" then b=1","if a then b="+std::string(33,'1'),
        a+"#"+std::string(8192,'x'),"if a then {"+std::string(260,'a')+"}",
        "if a then {"+std::string(256,' ')+"if a then {if a then b=3} else }"
    };
    for (const auto& text:invalid) {
        const auto before=output.writes;
        assert(update(active,tx,v.disk,a,text,allow)==Result::Rejected);
        assert(output.writes==before && tx.available() && v.get(live)==a);
        run(active,1);
    }
    assert(!allow.calls);
    std::string many;
    for(int i=0;i<60;i++) many+=a;
    assert(update(active,tx,v.disk,a,many,allow)==Result::Rejected && !allow.calls);
    run(active,1);
}

void transition() {
    Volume v(fresh());
    Transaction tx;
    IoTScenario active;
    load(active,a);
    assert(tx.boot(v.disk)==Boot::Ready);
    Allow allow;
    auto deny=[&](const Revision& proposal){
        assert(proposal==version(b));
        run(active,1);
        return false;
    };
    assert(update(active,tx,v.disk,a,b,deny)==Result::Rejected);
    assert(v.get(live)==a);
    run(active,1);
    bool blocked=false;
    onYield=[&] {
        blocked=update(active,tx,v.disk,a,b,allow)==Result::Blocked;
    };
    run(active,1);
    onYield=nullptr;
    assert(blocked && !allow.calls);
    const auto before=output.writes;
    assert(update(active,tx,v.disk,a,b,allow)==Result::Stored);
    assert(allow.calls==1 && output.writes==before && v.get(live)==b);
    run(active,2);
    assert(update(active,tx,v.disk,a,c,allow)==Result::Conflict);
    assert(update(active,tx,v.disk,b,b,allow)==Result::Unchanged);
    assert(allow.calls==1);
    run(active,2);
    assert(Activation::restore(active,tx,v.disk,version(b),digest(a),allow)==Result::Stored);
    assert(v.get(live)==a && allow.calls==2);
    run(active,1);
    const std::string nested="if a then {if b then b=42 else b=43}";
    assert(update(active,tx,v.disk,a,nested,allow)==Result::Stored);
    run(active,42);
    output.value.valD=0;
    active.exec("b");
    assert(output.value.valD==43);
    const auto count=output.writes;
    const std::string dormant="if missing then reboot()";
    assert(update(active,tx,v.disk,nested,dormant,allow)==Result::Stored);
    active.exec("a");
    assert(output.writes==count);
}

// The original J1 disk sees complete bytes. Only the parser's reader fails
// or sees altered text, so the approval callback must never be reached.
struct BadInput : Disk {
    using Disk::Disk;
    bool truncate=false;
    struct Reader : Disk::Reader {
        bool cut;
        Reader(BadInput& disk,Path p):Disk::Reader(disk,p),cut(disk.truncate) {}
        bool read(uint8_t* bytes,size_t n) {
            if (cut || !Disk::Reader::read(bytes,n)) return false;
            if (n) bytes[n-1]^=1;
            return true;
        }
    };
};
void readErrors() {
    Volume v(fresh());
    Transaction tx;
    BadInput disk(&v.fs);
    IoTScenario active;
    load(active,a);
    assert(tx.boot(disk)==Boot::Ready);
    Allow allow;
    for(bool cut:{true,false}) {
        disk.truncate=cut;
        assert(update(active,tx,disk,a,c,allow)==Result::Rejected);
        assert(!allow.calls && tx.available() && v.get(live)==a);
        run(active,1);
    }
    // A legacy reload requested during approval is deferred, not dropped.
    auto reload=[&](const Revision&) {load(active,b);return true;};
    assert(update(active,tx,v.disk,a,c,reload)==Result::Rejected);
    run(active,2);
}
void boundary() {
    Volume v(fresh(""));
    Transaction tx;
    IoTScenario active;
    assert(tx.boot(v.disk)==Boot::Ready);
    Allow allow;
    std::string script="#"+std::string(254,'x')+"\xf0\x9f\x8c\xa1\n"+a;
    script+="#"+std::string(8192-script.size()-1,'z');
    assert(script.size()==8192);
    assert(update(active,tx,v.disk,"",script,allow)==Result::Stored);
    run(active,1);
    assert(Activation::restore(active,tx,v.disk,version(script),digest(""),allow)==Result::Stored);
    const auto before=output.writes;
    active.exec("a");
    assert(output.writes==before);
}

struct LostAck : Disk {
    using Disk::Disk;
    bool install(){assert(Disk::install());return false;}
};
void uncertain() {
    Volume v(fresh());
    LostAck disk(&v.fs);
    Transaction tx;
    IoTScenario active;
    load(active,a);
    assert(tx.boot(disk)==Boot::Ready);
    Allow allow;
    assert(update(active,tx,disk,a,b,allow)==Result::Unknown);
    assert(v.get(live)==b && !tx.available());
    run(active,1);
}
#endif
}

int main(){
    trigger.value.valD=1;
    legacy();
#if IOTM_LOCAL_SCENARIO_J2
    rejectInvalid();
    transition();
    uncertain();
    readErrors();
    boundary();
    std::puts("J2 detached parse, approval, save, restore and uncertain outcome passed");
#endif
}
