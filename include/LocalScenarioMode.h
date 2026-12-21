#pragma once
#include <string.h>

#ifndef IOTM_LOCAL_SCENARIO_J4
#define IOTM_LOCAL_SCENARIO_J4 0
#endif
#if IOTM_LOCAL_SCENARIO_J4 != 0 && IOTM_LOCAL_SCENARIO_J4 != 1
#error "Invalid local scenario J4 mode"
#endif
#if IOTM_LOCAL_SCENARIO_J4
#include "LocalSettingsMode.h"
#if IOTM_LOCAL_SCENARIO_J2 != 1 || !IOTM_RPC_LOCAL_SETTINGS_RECOVERY || !defined(ESP8266) || !defined(esp8266_4mb)
#error "Scenario J4 requires J2 and ESP8266 4 MB E2 recovery"
#endif
#if IOTM_RPC_LOCAL_ENROLLMENT || IOTM_RPC_STORAGE_FIXTURE || IOTM_RPC_SETTINGS_SELFTEST
#error "Scenario J4 conflicts with maintenance modes"
#endif
#endif

namespace iotm_rpc { namespace scenario {

// LittleFS accepts relative names and normalizes repeated separators and
// dot components. Do not let a generic writer alias any transaction path.
inline bool reservedWrite(const char* path) {
    if (!path || !*path) return true;
    while (*path=='/') ++path;
    if (!*path || !strncmp(path,".scn-",5)) return true;
    const size_t n=strcspn(path,"/");
    if ((n==11 && !memcmp(path,"config.json",11)) ||
        (n==12 && !memcmp(path,"scenario.txt",12))) return true;
    for (const char* p=path;*p;) {
        const size_t len=strcspn(p,"/");
        if ((len==1 && *p=='.') || (len==2 && !memcmp(p,"..",2))) return true;
        p+=len;
        while (*p=='/') ++p;
    }
    return false;
}

inline bool legacyWriteAllowed(const char* path) {
    return !IOTM_LOCAL_SCENARIO_J4 || !reservedWrite(path);
}

}}  // namespace iotm_rpc::scenario
