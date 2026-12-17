#include "RpcLocalSavePolicy.h"
#include <cassert>
#include <cstdio>
using namespace iotm_rpc;
int main() {
    assert(!localSaveAuthenticated(false,false));
    assert(!localSaveAuthenticated(false,true));
    assert(!localSaveAuthenticated(true,false));
    assert(localSaveAuthenticated(true,true));
    assert(!strcmp(localSaveCredentialError(nullptr,"sample"),"WEB_AUTH_REQUIRED"));
    assert(!strcmp(localSaveCredentialError("admin",nullptr),"WEB_AUTH_REQUIRED"));
    assert(!strcmp(localSaveCredentialError("","sample"),"WEB_AUTH_REQUIRED"));
    assert(!strcmp(localSaveCredentialError("admin",""),"WEB_AUTH_REQUIRED"));
    assert(!localSaveCredentialError("admin","admin"));
    assert(!localSaveCredentialError("admin","synthetic-new-password"));
    assert(!localSaveCredentialError("owner","synthetic-password"));
    assert(localSaveAuthenticated(true,true) && !localSaveCredentialError("admin","admin"));
    assert(!localSaveAuthenticated(true,false) && !localSaveCredentialError("admin","admin"));
    std::puts("13 local save policy checks passed");
}
