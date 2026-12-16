#include "RpcNameValidation.h"
#include <cassert>
#include <cstring>
#include <string>
#include <iostream>
using namespace iotm_rpc;
int main() {
    auto valid=[](const std::string& s){return validDeviceName(s.data(),s.size());};
    assert(valid("Pump 1")); assert(valid(u8"Датчик моря")); assert(valid(u8"🌊"));
    assert(valid(std::string(96,'x'))); assert(!valid(std::string(97,'x')));
    assert(!valid("")); assert(!valid(" ")); assert(!valid(" x")); assert(!valid("x "));
    assert(!valid("x\n")); assert(!valid(std::string("a\0b",3)));
    assert(!valid("\xc0\xaf")); assert(!valid("\xed\xa0\x80")); assert(!valid("\xf4\x90\x80\x80"));
    assert(!valid("\xe2\x82")); assert(!valid("\xe2\x41\xac")); assert(!valid("\xc2\x80"));
    assert(!valid("\xe2\x80\xae")); assert(!validDeviceName(nullptr,1));
    assert(isReservedRpcTopic("/IoTmanager/abc","/IoTmanager/abc/rpc/v1"));
    assert(isReservedRpcTopic("/IoTmanager/abc","/IoTmanager/abc/rpc/v1/control"));
    assert(!isReservedRpcTopic("/IoTmanager/abc","/IoTmanager/abcd/rpc/v1"));
    assert(!isReservedRpcTopic("/IoTmanager/abc","/IoTmanager/abc/rpc/v10"));
    assert(!isReservedRpcTopic("/IoTmanager/abc","/IoTmanager/abc/rpc/control"));
    assert(!isReservedRpcTopic("/IoTmanager/abc","/IoTmanager/abc/r"));
    assert(!isReservedRpcTopic("/IoTmanager/abc",""));
    assert(!isReservedRpcTopic("","/rpc"));
    std::cout << "27 assertions passed\n";
}
