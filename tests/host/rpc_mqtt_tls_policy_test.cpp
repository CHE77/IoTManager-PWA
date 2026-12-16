#include "RpcMqttTlsPolicy.h"
#include <cassert>
#include <cstdio>
using iotm_rpc::mqttTlsConfigAllowed;
int main() {
    const char* host="broker.example.test";
    assert(mqttTlsConfigAllowed(host,8883,host,8883,true,true));
    assert(!mqttTlsConfigAllowed(host,1883,host,8883,true,true));
    assert(!mqttTlsConfigAllowed("other.example.test",8883,host,8883,true,true));
    assert(!mqttTlsConfigAllowed(host,8883,host,8883,false,true));
    assert(!mqttTlsConfigAllowed(host,8883,host,8883,true,false));
    assert(!mqttTlsConfigAllowed(nullptr,8883,host,8883,true,true));
    assert(!mqttTlsConfigAllowed(host,8883,nullptr,8883,true,true));
    assert(!mqttTlsConfigAllowed("",8883,"",8883,true,true));
    assert(!mqttTlsConfigAllowed(host,0,host,0,true,true));
    assert(!mqttTlsConfigAllowed(host,65536,host,0,true,true));
    assert(!mqttTlsConfigAllowed(host,-1,host,65535,true,true));
    std::puts("11 TLS configuration guard assertions passed");
}
