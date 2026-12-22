// Exercise the real firmware lexer, parser, event index and evaluator.
#include "scenario_fixture.h"
#include "../../src/classes/IoTScenario.cpp"
#include "LocalScenarioWs.h"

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

void bindings() {
    Volume v(fresh());
    Transaction tx;
    IoTScenario active;
    load(active,a);
    assert(tx.boot(v.disk)==Boot::Ready);
    Allow allow;
    IoTItem timer("clock","Timer"), lamp("lamp","ButtonOut"), sound("sound","Buzzer");
    IoTItems={&trigger,&output,&timer,&lamp,&sound};
    using E=BindingError;
    BindingIssue issue;
    auto reject=[&](const std::string& text,E error,int line=1) {
        Input input(text);
        auto before=output.writes;
        assert(Activation::save(active,tx,v.disk,version(a),digest(text),input,
                                text.size(),allow,&issue)==Result::Rejected);
        assert(issue.error==error && issue.line==line);
        assert(output.writes==before && !allow.calls && v.get(live)==a && tx.available());
        run(active,1);
    };
    reject("# one\r\n# two\rif a then missing=1",E::Missing,3);
    reject("if missing then reboot()",E::Missing);
    reject("if a then b=noSuchItem",E::Missing);
    reject("if a then {b=1;\nif a then sound.tone(440,missing)}",E::Missing,2);
    reject("if a then onStart=1",E::Assignment);
    reject("if a then onWifi++",E::Assignment);
    reject("if a then 1=2",E::Assignment);
    reject("if a then getTime()+=1",E::Assignment);
    reject("if a then lamp.change(1)",E::Arity);
    reject("if a then lamp.pulse()",E::Arity);
    for(const std::string arg:{"-1","0","2.5","1.0000000000000000001","2147483648","16777217","a","1+1","\"1\""}) {
        reject("if a then lamp.pulse("+arg+")",E::Argument);
    }
    reject("if a then sound.tone(440)",E::Arity);
    reject("if a then sound.tone(0,10)",E::Argument);
    reject("if a then sound.tones(440,100,220)",E::Arity);
    reject("if a then sound.tones(440,0)",E::Argument);
    reject("if a then clock.int(2147484)",E::Argument);
    reject("if a then clock.setInterval(-2147483648)",E::Argument);
    reject("if a then clock.setInitCountDown(-1)",E::Argument);
    reject("if a then b.change()",E::UnknownCommand);
    reject("if a then lamp.exit()",E::Reserved);
    reject("if a then b=getTime(1)",E::Arity);
    reject("if a then reboot()",E::UnknownCommand);
    reject("if a then unknown()",E::UnknownCommand);
    lamp.iAmLocal=false;
    reject("if a then lamp.change()",E::Remote);
    lamp.iAmLocal=true;
    IoTItem alias("alias","Variable"), duplicate("a","Variable"), event("onStart","Variable");
    alias.hash=trigger.hash;
    for(auto* other:{&alias,&duplicate}) {
        IoTItems.push_back(other);
        reject("if a then b=5",E::Ambiguous);
        IoTItems.pop_back();
    }
    IoTItems.push_back(&event);
    reject("if onStart then b=4",E::Reserved);
    event.iAmLocal=false;

    const std::string valid=
        "if onStart then {lamp.change();lamp.pulse(20.0);clock.int(-120);clock.reset();"
        "sound.tone(440,100);sound.tones(0,40,600,80);sound.notone()}\n"
        "if onWifi then {clock.setInitCountDown(0);clock.stop();clock.continue()}\n"
        "if onInit then {b=getHours();b.setInterval(2147483);b.doByInterval()}\n"
        "if a then b=7";
    auto change=[&](const Revision&){timer.subtype="Variable";return true;};
    Input first(valid);
    assert(Activation::save(active,tx,v.disk,version(a),digest(valid),first,
                            valid.size(),change,&issue)==Result::Rejected);
    assert(issue.error==E::Changed && issue.line==1 && v.get(live)==a);
    run(active,1);
    timer.subtype="Timer";
    Input second(valid);
    auto before=output.writes;
    assert(Activation::save(active,tx,v.disk,version(a),digest(valid),second,
                            valid.size(),allow,&issue)==Result::Stored);
    assert(issue.error==E::None && !issue.line && allow.calls==1 && output.writes==before);
    run(active,7);
    IoTItems.remove(&output);
    assert(Activation::restore(active,tx,v.disk,version(valid),digest(a),allow,&issue)==Result::Rejected);
    assert(issue.error==E::Missing && issue.line==1 && allow.calls==1 && v.get(live)==valid);
    IoTItems.push_back(&output);
    run(active,7);
    assert(Activation::restore(active,tx,v.disk,version(valid),digest(a),allow,&issue)==Result::Stored);
    assert(issue.error==E::None && allow.calls==2);
    run(active,1);
    IoTItems={&trigger,&output};
    std::puts("J3 item resolution, call contracts, diagnostics and revalidation passed");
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
    const std::string dormant="if a==0 then b=10";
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
void bootOwner() {
    for(const auto& text:{a+"if a then b=",a+"if a then gone=1",a+"#\xc0\x80"}) {
        Volume v(fresh(text));
        IoTScenario engine;
        Coordinator<Disk> owner(v.disk,engine);
        const auto original=v.chip.bytes;
        const auto writes=output.writes;
        Allow allow;
        Revision revision;
        assert(!owner.start() && owner.inspect()==Boot::Ready);
        assert(!owner.start() && !owner.revision(revision));
        assert(owner.inspect()==Boot::Blocked);
        assert(owner.restore(version(text),digest(a),allow)==Result::Blocked);
        engine.exec("a");
        assert(!allow.calls && writes==output.writes && v.chip.bytes==original);
    }
    for(const char* path:{cfg,live,"/.scn-next"}) {
        Volume v(fresh());
        IoTScenario engine;
        Coordinator<Disk> owner(v.disk,engine);
        assert(owner.inspect()==Boot::Ready);
        v.put(path,c);
        const auto changed=v.chip.bytes;
        assert(!owner.start() && v.chip.bytes==changed);
    }
    Volume v(fresh());
    IoTScenario engine;
    Coordinator<Disk> owner(v.disk,engine);
    v.put("/.scn-temp","broken");
    const auto image=v.chip.bytes;
    assert(owner.inspect()==Boot::Blocked && v.chip.bytes==image);
    assert(!owner.start() && !lfs_remove(&v.fs,"/.scn-temp"));
    assert(owner.inspect()==Boot::Blocked && !owner.start());
}

void recoveredPrograms() {
    Volume v(fresh());
    IoTScenario engine;
    Coordinator<Disk> owner(v.disk,engine);
    Revision revision;
    Allow allow;
    Input input(b);
    assert(owner.save(version(a),digest(b),input,b.size(),allow)==Result::Blocked);
    assert(owner.inspect()==Boot::Ready && !owner.revision(revision));
    assert(owner.save(version(a),digest(b),input,b.size(),allow)==Result::Blocked);
    assert(owner.start() && !owner.start() && owner.revision(revision) && revision==version(a));
    assert(owner.save(version(a),digest(b),input,8193,allow)==Result::Rejected);
    assert(!input.pos && !allow.calls);
    run(engine,1);
    unsigned nested=0;
    auto approve=[&](const Revision&) {
        ++nested;
        Input other(c);
        assert(!owner.revision(revision) && owner.inspect()==Boot::Blocked && !owner.start());
        assert(owner.save(version(a),digest(c),other,c.size(),allow)==Result::Blocked);
        assert(owner.restore(version(b),digest(a),allow)==Result::Blocked);
        assert(!other.pos && !allow.calls);
        return true;
    };
    for(bool undo:{false,true}) {
        std::vector<Image> stops;
        v.chip.snapshots=&stops;
        auto result=undo?owner.restore(version(b),digest(a),approve)
                        :owner.save(version(a),digest(b),input,b.size(),approve);
        v.chip.snapshots=nullptr;
        assert(result==Result::Stored && owner.revision(revision) && revision==version(undo?a:b));
        run(engine,undo?1:2);
        unsigned old=0,installed=0,aborted=0;
        for(const auto& image:stops) {
            Volume restart(image);
            const auto program=restart.get(live);
            assert(program==a || program==b);
            IoTScenario recovered;
            Coordinator<Disk> boot(restart.disk,recovered);
            const auto writes=output.writes;
            const auto status=boot.inspect();
            assert(status!=Boot::Blocked && boot.start());
            assert(boot.revision(revision) && revision==version(program));
            assert(restart.get(live)==program && writes==output.writes);
            if (status==Boot::Aborted) ++aborted;
            if (program==(undo?a:b)) ++installed; else ++old;
            run(recovered,program==a?1:2);
        }
        assert(old && installed && aborted);
        std::printf("J4 %s: %zu boot and dispatch snapshots passed\n",undo?"restore":"save",stops.size());
    }
    assert(nested==2);
}

void uncertainOwner() {
    Volume v(fresh());
    LostAck disk(&v.fs);
    IoTScenario engine;
    Coordinator<LostAck> owner(disk,engine);
    assert(owner.inspect()==Boot::Ready && owner.start());
    Input input(b);
    Allow allow;
    Revision revision;
    assert(owner.save(version(a),digest(b),input,b.size(),allow)==Result::Unknown);
    assert(!owner.revision(revision) && owner.inspect()==Boot::Blocked);
    assert(owner.restore(version(b),digest(a),allow)==Result::Blocked);
    run(engine,1);
    Volume restart(v.chip.bytes);
    IoTScenario recovered;
    Coordinator<Disk> next(restart.disk,recovered);
    assert(next.inspect()==Boot::Ready && next.start());
    run(recovered,2);
}

const uint8_t* bytesOf(const std::string& text) {
    return reinterpret_cast<const uint8_t*>(text.data());
}

// Observe the actual LittleFS program and erase callbacks, not just
// equality of the final flash image after a validation request.
void previewDrafts() {
    using P=PreviewCode;
    using E=BindingError;
    Volume v(fresh());
    IoTScenario engine;
    Coordinator<Disk> owner(v.disk,engine);
    const auto base=version(a);
    auto submit=[&](const std::string& text) {
        return owner.preview(base,digest(text),bytesOf(text),text.size());
    };
    assert(submit(b).code==P::Blocked && owner.inspect()==Boot::Ready);
    assert(submit(b).code==P::Blocked && owner.start());
    const auto before=v.chip.bytes;
    const auto writes=output.writes;
    std::vector<Image> mutations;
    v.chip.snapshots=&mutations;
    using S=ParseProblem;
    auto check=[&](const std::string& text,P expected,int row=0,E detail=E::None,
                   S cause=S::None) {
        const Preview report=submit(text);
        assert(report.code==expected && report.line==row && report.binding==detail && report.problem==cause);
        Revision still;
        assert(owner.revision(still) && still==base);
    };
    check(a,P::Valid);
    check(b,P::Valid);
    check("if a then {if b then b=3 else b=4}",P::Valid);
    check("if a then b.doByInterval()",P::Valid);
    check("",P::Size);
    check(std::string(8193,'#'),P::Size);
    assert(owner.preview(base,digest(a),nullptr,a.size()).code==P::Size);
    const std::string mixed="\xef\xbb\xbf# one\r\n# two\r# three\n";
    check(mixed+"if a then missing=1",P::Binding,4,E::Missing);
    check(mixed+"if a then b.unknown()",P::Binding,4,E::UnknownCommand);
    check(mixed+"if a then b.setInterval()",P::Binding,4,E::Arity);
    check(mixed+"if a then b.setInterval(-2147483648)",P::Binding,4,E::Argument);
    check(mixed+"if a then onInit++",P::Binding,4,E::Assignment);
    check(mixed+"if a b=4",P::Syntax,4,E::None,S::ExpectedThen);
    check(mixed+"if a then b=1.2.3",P::Syntax,4,E::None,S::InvalidNumber);
    check(mixed+"if a then b=\"unfinished\ntext",P::Syntax,4,E::None,S::UnclosedString);
    check(mixed+"if a then {b=1\nif a then }",P::Syntax,5,E::None,S::UnexpectedToken);
    check(mixed+"garbage",P::Syntax,4,E::None,S::ExpectedIf);
    check(mixed+"if a then b.()",P::Syntax,4,E::None,S::ExpectedCommand);
    check(mixed+"if a then b.change",P::Syntax,4,E::None,S::ExpectedOpenParen);
    check(mixed+"if (a then b=1",P::Syntax,4,E::None,S::ExpectedCloseParen);
    check(mixed+"if a then {b=1",P::Syntax,4,E::None,S::ExpectedCloseBlock);
    check(mixed+"if a then b.setInterval(1 2)",P::Syntax,4,E::None,S::ArgumentSeparator);
    check(mixed+"if a then b="+std::string(33,'1'),P::Limit,4);
    check(mixed+"if a then b="+std::string(10,'!')+"a",P::Limit,4);
    check(mixed+"if a then "+std::string(65,'a')+"=1",P::Limit,4);
    check(mixed+"if a then b=\""+std::string(513,'a')+"\"",P::Limit,4);
    check(mixed+"#\xf0\x9f",P::Encoding,4);
    check(mixed+"#\xed\xa0\x80",P::Encoding,4);
    check(mixed+std::string(1,'\0'),P::Encoding,4);
    std::string full="#"+std::string(254,'x')+"\xf0\x9f\x8c\xa1\n"+a;
    full+="#"+std::string(8192-full.size()-1,'x');
    check(full,P::Valid);
    assert(owner.preview(base,digest(b.substr(3)),bytesOf(b),b.size()).code==P::ContentMismatch);
    assert(owner.preview(base,digest(a),bytesOf("bad"),3).code==P::ContentMismatch);
    assert(owner.preview(version(c),digest(b),bytesOf(b),b.size()).code==P::Conflict);
    Revision stale{digest("[]"),base.scenario};
    assert(owner.preview(stale,digest(b),bytesOf(b),b.size()).code==P::Conflict);
    check(c,P::Valid);
    assert(output.writes==writes && mutations.empty() && before==v.chip.bytes);
    bool busy=false;
    onYield=[&] {busy=submit(b).code==P::Blocked;};
    run(engine,1);
    onYield=nullptr;
    assert(busy && mutations.empty());
    v.chip.snapshots=nullptr;

    // A preview cannot authorize a later save or retain its bindings.
    Input first(b);
    auto deny=[&](const Revision&) {assert(submit(c).code==P::Blocked);return false;};
    assert(owner.save(base,digest(b),first,b.size(),deny)==Result::Rejected);
    run(engine,1);
    Input second(b);
    Allow allow;
    assert(owner.save(base,digest(b),second,b.size(),allow)==Result::Stored && allow.calls==1);
    assert(submit(c).code==P::Conflict);
    run(engine,2);
}

struct ObservedDisk : Disk {
    using Disk::Disk;
    std::function<void()> observe;
    bool revision(Revision& value) {
        if (observe) observe();
        return Disk::revision(value);
    }
};

void previewRecheck() {
    using P=PreviewCode;
    for(bool mutateBinding:{false,true}) {
        Volume v(fresh());
        ObservedDisk disk(&v.fs);
        IoTScenario engine;
        Coordinator<ObservedDisk> owner(disk,engine);
        assert(owner.inspect()==Boot::Ready && owner.start());
        unsigned reads=0;
        auto submit=[&] {return owner.preview(version(a),digest(c),bytesOf(c),c.size());};
        disk.observe=[&] {
            assert(submit().code==P::Blocked);
            Input input(c);
            Allow allow;
            assert(owner.save(version(a),digest(c),input,c.size(),allow)==Result::Blocked);
            assert(!input.pos && !allow.calls);
            if (++reads==2) {
                if (mutateBinding) output.subtype="Timer";
                else v.put(cfg,"[]");
            }
        };
        const Preview report=submit();
        disk.observe=nullptr;
        assert(reads==2);
        if (mutateBinding) {
            assert(report.code==P::Binding && report.binding==BindingError::Changed && report.line==1);
            output.subtype="Variable";
            assert(submit().code==P::Valid);
        } else {
            assert(report.code==P::Storage && submit().code==P::Blocked);
            Revision out;
            assert(!owner.revision(out));
        }
        assert(v.get(live)==a);
        run(engine,1);
    }
    std::puts("J5 read-only draft diagnostics, dispatch, storage and binding rechecks passed");
}

std::string hexDigest(const std::string& text) {
    const auto d=digest(text);
    std::string result;
    for (auto byte:d.bytes) {
        const char* digits="0123456789abcdef";
        result+=digits[byte>>4];
        result+=digits[byte&15];
    }
    return result;
}

void localPreviewFrames() {
    Volume v(fresh());
    IoTScenario engine;
    Coordinator<Disk> owner(v.disk,engine);
    assert(owner.inspect()==Boot::Ready && owner.start());
    const std::string id="0123456789abcdef|";
    const std::string prefix=id+hexDigest(config)+"|"+hexDigest(a)+"|";
    const std::string draft="\xef\xbb\xbf# test|draft\r\nif a then b=32";
    const auto payload=prefix+hexDigest(draft)+"|"+draft;
    PreviewReply reply{};
    auto send=[&](const std::string& frame,bool secured=true,bool auth=true) {
        return previewFrame(owner,secured,auth,bytesOf(frame),frame.size(),reply);
    };
    std::vector<Image> mutations;
    v.chip.snapshots=&mutations;
    const auto writes=output.writes;
    assert(!send(payload,false,true) && !send(payload,true,false));
    for (size_t n=0;n<=212;++n) assert(!send(payload.substr(0,n)));
    for (size_t i:{0,16,17,81,82,146,147,211}) {
        auto bad=payload;
        bad[i]='X';
        assert(!send(bad));
    }
    assert(!send(payload+std::string(8192,'x')));
    assert(send(payload) && reply=="/scncheck|"+id+"valid|0");
    assert(send(payload+"x") && reply=="/scncheck|"+id+"mismatch|0");
    const std::string invalid="# first\nif a then privateId=1";
    assert(send(prefix+hexDigest(invalid)+"|"+invalid) && reply=="/scncheck|"+id+"missing|2");
    const std::string syntax="# first\nif a b=1";
    assert(send(prefix+hexDigest(syntax)+"|"+syntax) && reply=="/scncheck|"+id+"then|2");
    assert(send(id+hexDigest("[]")+payload.substr(81)) && reply=="/scncheck|"+id+"conflict|0");
    assert(mutations.empty() && writes==output.writes && v.get(live)==a);
    v.chip.snapshots=nullptr;
    run(engine,1);
    std::puts("J6 authenticated local preview framing and no mutation passed");
}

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
    bindings();
    transition();
    uncertain();
    bootOwner();
    recoveredPrograms();
    uncertainOwner();
    previewDrafts();
    previewRecheck();
    localPreviewFrames();
    readErrors();
    boundary();
    std::puts("J2 detached parse, approval, save, restore and uncertain outcome passed");
#endif
}
