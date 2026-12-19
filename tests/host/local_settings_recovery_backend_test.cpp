// Production entry points, real ArduinoJson and synthetic LittleFS.
#include "../../src/RpcSettingsBackend.cpp"
#include <cstdio>

using namespace iotm_rpc;
const std::string before = R"({"name":"first","weblogin":"u","webpass":"p"})";
const std::string after = R"({"name":"second","weblogin":"u","webpass":"p"})";

void reset() {
    disk=Disk{};
    disk.stage.missing=disk.next.missing=disk.decision.missing=true;
    disk.live.bytes=before;
    recoveryReady=recoveryChecked=false;
    settingsFlashJson=String{};
    settingsFlashJson=before;
    Serial.log.clear();
}
SettingsCommit save(const std::string& value) {
    const char* reason=nullptr;
    return saveLocalSettingsTransaction(reinterpret_cast<const uint8_t*>(value.data()),
                                        value.size(),reason);
}
void blocked() {
    const auto writes=disk.mutations;
    const char* reason=nullptr;
    assert(save(after)==SettingsCommit::NotCommitted);
    assert(saveLocalTimezoneTransaction(3,reason)==SettingsCommit::NotCommitted);
    assert(writes==disk.mutations);
}
void boot(bool mounted,const char* status,bool allowed) {
    Serial.log.clear();
    recoveryReady=recoveryChecked=false;
    assert(recoverLocalSettingsAtBoot(mounted)==allowed);
    const auto operations=disk.lookups+disk.opens+disk.mutations;
    assert(recoverLocalSettingsAtBoot(true)==allowed);
    assert(operations==disk.lookups+disk.opens+disk.mutations);
    assert(Serial.log==std::string("Local settings recovery E2: ")+status+"\n");
    if (!allowed) blocked();
}
int main() {
    reset();
    blocked();
    boot(false,"FS_UNAVAILABLE",false);
    assert(!disk.lookups && !disk.opens);
    disk.stage.missing=false;
    disk.stage.bytes=after;
    boot(true,"MANUAL_RECOVERY_REQUIRED",false);
    assert(!disk.mutations && disk.stage.bytes==after);
    reset();
    disk.next.missing=false;
    disk.next.wrongSize=true;
    boot(true,"MANUAL_RECOVERY_REQUIRED",false);
    assert(!disk.mutations);
    disk.next.wrongSize=false;
    boot(true,"PREPARE_ABORTED",true);
    assert(disk.next.missing && disk.live.bytes==before);
    reset();
    disk.next.missing=false;
    disk.next.bytes="IOT2";
    boot(true,"LIVE_READ_ONLY_MANUAL_REVIEW",true);
    blocked();
    assert(!disk.mutations && disk.next.bytes=="IOT2");
    reset();
    disk.live.bytes=before+"x";
    boot(true,"MANUAL_RECOVERY_REQUIRED",false);
    reset();
    boot(true,"READY",true);
    assert(save(before)==SettingsCommit::Committed && !disk.mutations);
    disk.next.lookupError=true;
    blocked();
    disk.next.lookupError=false;
    disk.live.bytes=after;
    assert(save(before)==SettingsCommit::NotCommitted && !disk.mutations);
    reset();
    boot(true,"READY",true);
    assert(save(after)==SettingsCommit::Committed);
    assert(disk.live.bytes==after && settingsFlashJson==after && !disk.decision.missing);
    assert(disk.next.missing && disk.publications==1);
    const auto writes=disk.mutations;
    boot(true,"READY",true);
    assert(disk.mutations==writes);
    const char* reason=nullptr;
    assert(saveLocalTimezoneTransaction(3,reason)==SettingsCommit::Committed);
    assert(disk.live.bytes.find("\"timezone\":3")!=std::string::npos);
    assert(disk.publications==2 && disk.live.bytes==settingsFlashJson);
    disk.decision.failAt=3;
    const auto intact=disk.mutations;
    boot(true,"MANUAL_RECOVERY_REQUIRED",false);
    assert(disk.mutations==intact);
    disk.decision.failAt=std::string::npos;
    disk.decision.bytes.back()^=1;
    boot(true,"MANUAL_RECOVERY_REQUIRED",false);
    assert(disk.mutations==intact);
    reset();
    boot(true,"READY",true);
    disk.failRenameAt=2; // The decision is durable, installation failed.
    assert(save(after)==SettingsCommit::Unknown);
    assert(disk.live.bytes==before && settingsFlashJson==before && !disk.publications);
    blocked();
    disk.next.bytes.resize(7);
    boot(true,"COMMIT_REPLAYED",true);
    assert(disk.live.bytes==after && disk.next.missing && !disk.decision.missing);
    const auto installed=disk.mutations;
    boot(true,"READY",true);
    assert(installed==disk.mutations);
    std::puts("E2 boot, verified publication, replay and preserved ambiguity passed");
}
