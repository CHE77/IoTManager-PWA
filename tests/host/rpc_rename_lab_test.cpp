#include "../../src/RpcSettingsBackend.cpp"
#include "rename_lab.h"
#include <sys/wait.h>

using namespace rename_lab;

static std::string id(unsigned n) {
    char buf[33];
    snprintf(buf,sizeof(buf),"%032x",n);
    return buf;
}
static void expect(const Reply& reply,const char* status,unsigned revision) {
    assert(!strcmp(reply.result,status) && reply.revision == revision);
}

int main() {
    // The host runner supplies a fresh, private temporary working directory.
    assert(!access("rename-test-only",F_OK));
    disk = Disk{};
    disk.next.missing = disk.stage.missing = disk.decision.missing = true;
    {
        Store store;
        assert(store.lock());
        const std::string data = R"({"revision":1,"receipts":[],"settings":{"name":"A","timezone":2,"weblogin":"u","webpass":"dummy","ap":"same","nested":{"id":42}}})";
        assert(store.create(Path::Live,reinterpret_cast<const uint8_t*>(data.data()),data.size()));
    }
    {
        Editor editor;
        assert(editor.boot());
        Editor secondProcess;
        assert(!secondProcess.boot());
        assert(recoverLocalSettingsAtBoot(true));
        expect(editor.execute('S'),"CURRENT",1);
        expect(editor.execute('W',id(1),1,"A"),"UNCHANGED",1);
        expect(editor.execute('W',id(1),1," bad"),"INVALID",0);
        expect(editor.execute('W',id(1),1,std::string("A\0B",3)),"INVALID",0);
        {
            LocalSettingsWriteGate::Lease lock(localSettingsGate);
            expect(editor.execute('W',id(1),1,"B"),"BUSY",0);
            lock.finish(SettingsCommit::NotCommitted);
        }
        assert(editor.store.replacements == 0);
        expect(editor.execute('W',id(1),1,"B"),"APPLIED",2);
        expect(editor.execute('W',id(1),1,"B"),"CONFIRMED",2);
        expect(editor.execute('W',id(1),1,"X"),"ID_REUSED",2);
        expect(editor.execute('W',id(2),1,"C"),"CONFLICT",2);
        assert(editor.store.replacements == 2);
        expect(editor.execute('W',id(3),2,"A"),"APPLIED",3);
        expect(editor.execute('W',id(2),1,"C"),"CONFLICT",3); // A -> B -> A
        assert(disk.live.bytes == R"({"name":"A","timezone":2,"weblogin":"u","webpass":"dummy","ap":"same","nested":{"id":42}})");
    }
    for (unsigned cut : {0u,1u,2u}) {
        const auto child = fork();
        assert(child >= 0);
        if (!child) {
            Editor editor;
            assert(editor.boot());
            editor.store.interruptBeforeDecision = !cut;
            editor.store.interruptAfter = cut;
            expect(editor.execute('W',id(30+cut),cut ? 2+cut : 3,"Насос "+std::to_string(cut)),"UNKNOWN",0);
            expect(editor.execute('W',id(90),2+cut,"other"),"UNKNOWN",0);
            _exit(0);
        }
        int status = 0;
        assert(waitpid(child,&status,0)==child && WIFEXITED(status) && !WEXITSTATUS(status));
        Editor recovered;
        assert(recovered.boot());
        const auto writes = recovered.store.replacements;
        if (!cut) {
            expect(recovered.execute('Q',id(30)),"UNCONFIRMED",3);
            assert(recovered.execute('S').name == "A" && !writes);
            continue;
        }
        expect(recovered.execute('Q',id(30+cut)),"CONFIRMED",3+cut);
        expect(recovered.execute('W',id(30+cut),2+cut,"Насос "+std::to_string(cut)),"CONFIRMED",3+cut);
        assert(recovered.store.replacements == writes);
    }
    Editor editor;
    assert(editor.boot());
    expect(editor.execute('Q',id(99)),"UNCONFIRMED",5);
    assert(editor.execute('Q',id(31)).name == "Насос 2");
    // A full history must also fit when every byte needs JSON escaping.
    for (unsigned i=5;i<16;++i) {
        const std::string longest(96,i%2 ? '"' : '\\');
        expect(editor.execute('W',id(10+i),i,longest),"APPLIED",i+1);
        assert(editor.execute('S').name == longest);
    }
    expect(editor.execute('W',id(100),16,std::string(97,'x')),"INVALID",0);
    expect(editor.execute('Q',id(18)),"CONFIRMED",16);
    expect(editor.execute('Q',id(17)),"UNCONFIRMED",16);
    expect(editor.execute('Q',id(1)),"UNCONFIRMED",16);
    expect(editor.execute('W',id(1),1,"B"),"CONFLICT",16);
    std::puts("H2/H3 rename: conflict, ABA, idempotency, replay and verified readback passed");
}
