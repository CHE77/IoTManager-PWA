// Compile the production boot inspector and both writers with SDK stand-ins
// and the same ArduinoJson dependency as the firmware.
#include "../../src/RpcSettingsBackend.cpp"
#include <cstdio>

using namespace iotm_rpc;
const std::string valid = R"({"name":"lab","weblogin":"u","webpass":"p"})";
const std::string ready = "Local settings boot recovery: READY (live=JSON_OBJECT, stage=NOT_FOUND)\n";

void reset() {
    assert(localSettingsGate.available());
    localSettingsBootRecovery = LocalSettingsBootRecovery{};
    disk = Disk{};
    disk.live.bytes = valid;
    disk.stage.missing = true;
    Serial.log.clear();
    settingsFlashJson = String{};
    settingsFlashJson = valid;
}

SettingsCommit save(const char*& reason) {
    return saveLocalSettingsTransaction(reinterpret_cast<const uint8_t*>(valid.data()),
                                        valid.size(),reason);
}

void blocked(const char* expected) {
    const char* reason = nullptr;
    const unsigned mutations = disk.mutations;
    const auto previous = settingsFlashJson;
    assert(save(reason) == SettingsCommit::NotCommitted && !strcmp(reason,expected));
    assert(saveLocalTimezoneTransaction(2,reason) == SettingsCommit::NotCommitted);
    assert(!strcmp(reason,expected));
    assert(disk.mutations == mutations && settingsFlashJson == previous);
}

void inspect(const std::string& expected,bool mounted=true) {
    const auto before = disk;
    inspectLocalSettingsRecoveryAtBoot(mounted);
    assert(Serial.log == expected);
    assert(!disk.mutations && !disk.publications);
    assert(before.live.bytes == disk.live.bytes && before.live.missing == disk.live.missing);
    assert(before.stage.bytes == disk.stage.bytes && before.stage.missing == disk.stage.missing);
    const unsigned calls = disk.opens + disk.lookups;
    if (!mounted) assert(!calls);
    inspectLocalSettingsRecoveryAtBoot(true);
    assert(Serial.log == expected && calls == disk.opens + disk.lookups);
    if (expected != ready) {
        blocked("BOOT_RECOVERY_REVIEW_REQUIRED");
        assert(calls == disk.opens + disk.lookups);
    }
}

int main() {
    const std::string live = "Local settings boot recovery: LIVE_REVIEW_REQUIRED (live=";
    const std::string stage = "Local settings boot recovery: STAGE_REVIEW_REQUIRED (live=JSON_OBJECT, stage=";
    const std::string absent = ", stage=NOT_FOUND)\n";
    reset();
    blocked("BOOT_RECOVERY_REVIEW_REQUIRED");
    inspect("Local settings boot recovery: FS_UNAVAILABLE (live=UNCHECKED, stage=UNCHECKED)\n",false);
    for (const std::string bad : {"","{","{}","[]","null","42",R"({"name":"lab"})",
            R"({"name":"","weblogin":"u","webpass":"p"})",R"({"name":"lab","weblogin":"u","webpass":0})"}) {
        reset();
        disk.live.bytes = bad;
        inspect(live+"REJECTED"+absent);
    }
    for (const auto& bad : {valid.substr(0,valid.size()-1),valid+" \t{}",valid+"x",
                            valid+std::string(1,'\0'),valid+std::string(4097-valid.size(),' ')}) {
        reset();
        disk.live.bytes = bad;
        inspect(live+"REJECTED"+absent);
    }
    for (size_t n : {4095,4096}) {
        reset();
        disk.live.bytes = valid + "\t\r\n" + std::string(n-valid.size()-3,' ');
        inspect(ready);
    }
    reset();
    disk.live.missing = true;
    inspect(live+"NOT_FOUND"+absent);
    for (auto flag : {&Entry::lookupError,&Entry::openError,&Entry::badPosition}) {
        reset();
        disk.live.*flag = true;
        inspect(live+"UNCHECKED"+absent);
    }
    for (size_t offset : {size_t(0),valid.size()-1,valid.size()+1}) {
        reset();
        disk.live.bytes += "  ";
        disk.live.failAt = offset;
        inspect(live+"UNCHECKED"+absent);
    }
    reset();
    DynamicJsonDocument small(64);
    assert(inspectSettingsSnapshot(livePath,small) == LocalSettingsSnapshot::Unchecked);
    assert(!disk.opens && !disk.mutations);
    disk.live.bytes = R"({"array":[)";
    for (int i=0; i<1000; ++i) disk.live.bytes += "0,";
    disk.live.bytes += "0]}";
    inspect(live+"UNCHECKED"+absent);
    reset();
    disk.stage.lookupError = true;
    inspect(stage+"UNCHECKED)\n");
    reset();
    disk.stage.missing = false;
    disk.stage.bytes = valid;
    inspect(stage+"JSON_OBJECT)\n");
    reset();
    disk.stage.missing = false;
    disk.stage.bytes = "{}";
    inspect(stage+"REJECTED)\n");
    reset();
    disk.stage.missing = false;
    disk.stage.bytes = valid;
    disk.stage.failAt = 3;
    inspect(stage+"UNCHECKED)\n");
    reset();
    disk.live.bytes = "x";
    disk.stage.missing = false;
    disk.stage.bytes = valid;
    inspect(live+"REJECTED, stage=JSON_OBJECT)\n");

    reset();
    inspect(ready);
    disk.stage.lookupError = true;
    blocked("STAGING_FILE_EXISTS");
    disk.stage.lookupError = false;
    disk.stage.missing = false;
    disk.stage.bytes = "orphan";
    blocked("STAGING_FILE_EXISTS");
    assert(disk.stage.bytes == "orphan" && !disk.mutations);
    reset();
    inspect(ready);
    // Fail the last stage lookup, after preparation and both preflight checks.
    disk.lookupFailureAt = disk.lookups + 6;
    const char* reason = nullptr;
    assert(save(reason) == SettingsCommit::NotCommitted);
    assert(disk.lookups == disk.lookupFailureAt && !disk.mutations && disk.stage.missing);
    reset();
    inspect(ready);
    disk.collision = true;
    assert(save(reason) == SettingsCommit::NotCommitted);
    assert(!disk.mutations && disk.stage.bytes == "other writer" && !disk.stage.missing);
    reset();
    inspect(ready);
    assert(save(reason) == SettingsCommit::Committed && disk.publications == 1);
    assert(saveLocalTimezoneTransaction(2,reason) == SettingsCommit::Committed);
    assert(disk.publications == 2 && disk.live.bytes.find("\"timezone\":2") != std::string::npos);
    assert(settingsFlashJson == disk.live.bytes && disk.stage.missing);
    disk.renameError = true;
    assert(save(reason) == SettingsCommit::Unknown);
    inspectLocalSettingsRecoveryAtBoot(true);
    blocked("OUTCOME_UNKNOWN_REBOOT_REQUIRED");
    assert(Serial.log == ready && disk.publications == 2);
    std::puts("Boot input, status, stage ownership and both local writers passed");
}
