#include "scenario_fixture.h"

namespace {
const char* backup="/.scn-backup";
const char* temp="/.scn-temp";
const char* nextFile="/.scn-next";
template<class Store>
Result save(Transaction& tx,Store& disk,const std::string& from,const std::string& to) {
    Input input(to);
    auto check=[&](const Revision& proposed) {return proposed==version(to);};
    return tx.save(disk,version(from),digest(to),input,to.size(),check);
}
template<class Store>
Result restore(Transaction& tx,Store& disk,const std::string& from,const std::string& to) {
    auto check=[&](const Revision& proposed) {return proposed==version(to);};
    return tx.restore(disk,version(from),digest(to),check);
}

void guards() {
    Disk unmounted(nullptr);
    Transaction locked;
    assert(locked.boot(unmounted)==Boot::Blocked);
    Volume v(fresh());
    auto& s=v.disk;
    assert(locked.boot(s)==Boot::Blocked);
    Transaction tx;
    const auto before=v.chip.bytes;
    assert(save(tx,s,a,b)==Result::Blocked);
    assert(tx.boot(s)==Boot::Ready);
    assert(save(tx,s,b,c)==Result::Conflict);
    assert(save(tx,s,a,a)==Result::Unchanged);
    assert(restore(tx,s,a,b)==Result::Conflict);
    Input input(b);
    auto allow=[](const Revision&) {return true;};
    assert(tx.save(s,version(a),digest(b),input,limit+1,allow)==Result::Rejected);
    assert(tx.save(s,version(a),digest(b),input,0,allow)==Result::Rejected);
    assert(input.pos==0 && v.chip.bytes==before);
    auto deny=[&](const Revision&) {
        assert(!tx.available());
        assert(save(tx,s,a,c)==Result::Blocked);
        return false;
    };
    assert(tx.save(s,version(a),digest(b),input,b.size(),deny)==Result::Rejected);
    assert(tx.available() && v.get(live)==a);
    assert(save(tx,s,a,b)==Result::Stored);
    assert(v.get(backup).substr(sizeof(Record))==a);
    const auto stored=v.chip.bytes;
    assert(save(tx,s,a,c)==Result::Conflict);
    assert(restore(tx,s,b,c)==Result::Conflict);
    assert(v.chip.bytes==stored);
    assert(restore(tx,s,b,a)==Result::Stored);
    const auto undone=v.chip.bytes;
    assert(restore(tx,s,a,a)==Result::Unchanged);
    assert(v.get(live)==a && v.chip.bytes==undone);
    v.put(cfg,"[]");
    const auto external=v.chip.bytes;
    assert(save(tx,s,a,b)==Result::Conflict);
    assert(v.chip.bytes==external);
}

void interruptions(Volume& v,const std::string& old,const std::string& target,bool undo) {
    Transaction tx;
    assert(tx.boot(v.disk)==Boot::Ready);
    std::vector<Image> stops;
    v.chip.snapshots=&stops;
    const auto result=undo ? restore(tx,v.disk,old,target) : save(tx,v.disk,old,target);
    v.chip.snapshots=nullptr;
    assert(result==Result::Stored && v.get(live)==target);
    assert(v.get(backup).substr(sizeof(Record))==(undo?target:old));
    unsigned prior=0,installed=0,aborted=0;
    for (const auto& image:stops) {
        Volume restart(image);
        const auto contents=restart.get(live);
        assert(contents==old || contents==target);
        if (contents==target) {
            ++installed;
            assert(restart.get(backup).substr(sizeof(Record))==(undo?target:old));
        } else ++prior;
        Transaction recovered;
        std::vector<Image> during;
        restart.chip.snapshots=&during;
        const auto state=recovered.boot(restart.disk);
        restart.chip.snapshots=nullptr;
        assert(state!=Boot::Blocked && restart.get(live)==contents && restart.get(cfg)==config);
        if (state==Boot::Aborted) ++aborted;
        for (const auto& cut:during) {
            Volume retry(cut);
            Transaction guard;
            assert(guard.boot(retry.disk)!=Boot::Blocked && retry.get(live)==contents);
        }
        Volume again(restart.chip.bytes);
        Transaction clean;
        assert(clean.boot(again.disk)==Boot::Ready && again.get(live)==contents);
        assert(again.chip.bytes==restart.chip.bytes);
    }
    assert(prior && installed && aborted);
    std::printf("%s: %zu snapshots, %u prior, %u installed, %u aborted\n",
                undo?"restore":"save",stops.size(),prior,installed,aborted);
}

struct Uncertain : Disk {
    bool after;
    Uncertain(lfs_t* fs,bool replaced):Disk(fs),after(replaced) {}
    bool install() {
        if (after) assert(Disk::install());
        return false;
    }
};

struct LostReadback : Disk {
    bool installed=false;
    using Disk::Disk;
    bool install() {
        installed=Disk::install();
        return installed;
    }
    bool revision(Revision& rev) { return !installed && Disk::revision(rev); }
};

void readFailures() {
    Volume v(fresh());
    LostReadback disk(&v.fs);
    Transaction tx;
    assert(tx.boot(disk)==Boot::Ready);
    assert(save(tx,disk,a,b)==Result::Unknown && disk.installed && !tx.available());
    const auto durable=v.chip.bytes;
    Volume mounted(durable);
    mounted.cfg.read=[](const lfs_config*,lfs_block_t,lfs_off_t,void*,lfs_size_t)->int {
        return LFS_ERR_IO;
    };
    Transaction failed;
    assert(failed.boot(mounted.disk)==Boot::Blocked);
    assert(mounted.chip.bytes==durable);
    Volume retry(durable);
    Transaction clean;
    assert(clean.boot(retry.disk)==Boot::Ready && retry.get(live)==b);
    assert(restore(clean,retry.disk,b,a)==Result::Stored && retry.get(live)==a);
}

void changedDuringCheck() {
    for (const char* path:{cfg,live,nextFile,temp}) {
        Volume v(fresh());
        Transaction tx;
        assert(tx.boot(v.disk)==Boot::Ready);
        Input input(b);
        auto race=[&](const Revision&) {v.put(path,c);return true;};
        assert(tx.save(v.disk,version(a),digest(b),input,b.size(),race)==Result::Blocked);
        assert(!tx.available() && v.get(live)==(path==live?c:a));
        assert(v.get(path)==c);
        Volume remount(v.chip.bytes);
        Transaction next;
        assert(next.boot(remount.disk)==Boot::Blocked && remount.chip.bytes==v.chip.bytes);
    }
}

void faults() {
    for (bool after:{false,true}) {
        Volume v(fresh());
        Uncertain disk(&v.fs,after);
        Transaction tx;
        assert(tx.boot(disk)==Boot::Ready);
        assert(save(tx,disk,a,b)==Result::Unknown);
        assert(save(tx,disk,b,c)==Result::Blocked);
        Volume retry(v.chip.bytes);
        Transaction reboot;
        assert(reboot.boot(retry.disk)!=Boot::Blocked);
        assert(retry.get(live)==(after?b:a));
    }
    for (const char* path:{backup,temp,nextFile}) {
        Volume v(fresh());
        v.put(path,"unrecognized");
        const auto image=v.chip.bytes;
        Transaction tx;
        assert(tx.boot(v.disk)==Boot::Blocked && v.chip.bytes==image);
    }
    Volume v(fresh());
    Transaction tx;
    assert(tx.boot(v.disk)==Boot::Ready);
    assert(save(tx,v.disk,a,b)==Result::Stored);
    auto damaged=v.get(backup);
    damaged.back()^=1;
    v.put(backup,damaged);
    const auto image=v.chip.bytes;
    assert(restore(tx,v.disk,b,a)==Result::Blocked && v.chip.bytes==image);
    for (const auto& candidate:{c,std::string(limit,'x')}) {
        Volume small(fresh());
        Transaction t;
        Input input(candidate);
        auto check=[](const Revision&) {return true;};
        assert(t.boot(small.disk)==Boot::Ready);
        // Wrong digest, then insufficient space for the full candidate.
        const Digest target=candidate==c ? digest(b) : digest(candidate);
        assert(t.save(small.disk,version(a),target,input,candidate.size(),check)==Result::Blocked);
        if (candidate.size()==limit) assert(input.pos<limit);
        assert(small.get(live)==a && !t.available());
    }
}
}

int main() {
    guards();
    faults();
    readFailures();
    changedDuringCheck();
    Volume v(fresh());
    interruptions(v,a,b,false);
    interruptions(v,b,c,false);
    interruptions(v,c,b,true);
    Volume empty(fresh(""));
    interruptions(empty,"",b,false);
    interruptions(empty,b,"",true);
    std::puts("J1 scenario version, verified backup, save, restore and remount checks passed");
}
