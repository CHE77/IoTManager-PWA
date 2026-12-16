#include "RpcRenameTransaction.h"
#include <cassert>
#include <iostream>
#include <string>
using namespace iotm_rpc;
struct Fake {
    std::string name="old", other="untouched";
    int reads=0, writes=0, failReadAt=0;
    bool wrongReadback=false;
    NameCommitResult result=NameCommitResult::Committed;
    bool read(NameSnapshot& s) {
        ++reads;
        if(reads==failReadAt) return false;
        auto v=wrongReadback && reads>1 ? std::string("wrong") : name;
        s.size=v.size(); if(s.size>96) return false;
        memcpy(s.value,v.data(),v.size()); return true;
    }
    NameCommitResult replace(const NameSnapshot& old,const char* next,size_t n) {
        ++writes;
        assert(old.same(name.data(),name.size()));
        if(result==NameCommitResult::Committed) name.assign(next,n);
        return result;
    }
    RenameResult run(const char* old,const char* next) {
        return renameDeviceName(*this,old,strlen(old),next,strlen(next));
    }
};
int main() {
    {Fake f; assert(f.run("old","new")==RenameResult::Applied); assert(f.name=="new"&&f.other=="untouched"&&f.writes==1);}
    {Fake f; assert(f.run("stale","new")==RenameResult::Conflict); assert(f.writes==0);}
    {Fake f; assert(f.run("old","old")==RenameResult::Unchanged); assert(f.writes==0);}
    {Fake f; assert(f.run("old","\n")==RenameResult::InvalidName); assert(f.reads==0&&f.writes==0);}
    {Fake f; f.failReadAt=1; assert(f.run("old","new")==RenameResult::ReadError); assert(f.writes==0);}
    {Fake f; f.result=NameCommitResult::NotCommitted; assert(f.run("old","new")==RenameResult::WriteFailed); assert(f.name=="old"&&f.writes==1);}
    {Fake f; f.result=NameCommitResult::Unknown; assert(f.run("old","new")==RenameResult::OutcomeUnknown); assert(f.writes==1);}
    {Fake f; f.failReadAt=2; assert(f.run("old","new")==RenameResult::OutcomeUnknown); assert(f.writes==1);}
    {Fake f; f.wrongReadback=true; assert(f.run("old","new")==RenameResult::OutcomeUnknown); assert(f.writes==1);}
    std::cout << "18 assertions passed\n";
}
