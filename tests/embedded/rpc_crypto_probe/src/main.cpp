#include "../../../../include/RpcCryptoSelfTest.h"
void setup() {
    Serial.begin(115200);
    delay(1000);
    iotm_rpc_selftest::run();
}
void loop() { delay(1000); }
