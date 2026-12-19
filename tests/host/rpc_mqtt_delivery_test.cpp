// Real PubSubClient parser and E2 backend. The only transport is an in-memory FIFO.
#include "../../src/RpcSettingsBackend.cpp"
#include "RpcMqttDelivery.h"
#include <cassert>
#include <cstdio>
#include <deque>
#include <vector>

using namespace iotm_rpc;
namespace {
struct Wire : Client {
    std::deque<uint8_t> input;
    std::vector<uint8_t> sent;
    bool online = false;
    int connect(IPAddress,uint16_t) override { return 0; }
    int connect(const char*,uint16_t) override {
        online = true;
        input = {0x20,2,0,0}; // clean CONNACK
        return 1;
    }
    size_t write(uint8_t b) override { sent.push_back(b); return 1; }
    size_t write(const uint8_t* p,size_t n) override {
        sent.insert(sent.end(),p,p+n);
        return n;
    }
    int available() override { return static_cast<int>(input.size()); }
    int read() override {
        if (input.empty()) return -1;
        int v = input.front();
        input.pop_front();
        return v;
    }
    int read(uint8_t*,size_t) override { assert(false); return -1; }
    int peek() override { assert(false); return -1; }
    void flush() override {}
    void stop() override { online = false; input.clear(); }
    uint8_t connected() override { return online; }
    operator bool() override { return online; }

    void publish(uint8_t flags,const std::string& topic,const std::string& payload) {
        input.push_back(MQTTPUBLISH | flags);
        size_t length = 2 + topic.size() + (flags & MQTTQOS1 ? 2 : 0) + payload.size();
        do {
            uint8_t digit = length % 128;
            length /= 128;
            input.push_back(digit | (length ? 128 : 0));
        } while (length);
        input.push_back(topic.size() >> 8);
        input.push_back(topic.size() & 255);
        input.insert(input.end(),topic.begin(),topic.end());
        if (flags & MQTTQOS1) input.insert(input.end(),{0,7});
        input.insert(input.end(),payload.begin(),payload.end());
    }
};

struct Authority : ReadAuthority {
    ReadState state;
    Authority() {
        state.localOptIn = state.authenticatedPrivateSession = true;
        state.cleanSession = state.brokerRejectsRetainedRequests = true;
        state.deviceTlsVerified = state.clientWssVerified = true;
        state.binding.device = state.grant.device = 1;
        state.binding.principal = state.grant.principal = 2;
        state.binding.connection = 3;
        state.binding.session = 4;
        state.grant.role = ReadRole::Viewer;
        state.grant.revision = 5;
        state.grant.settingsSafe = true;
    }
    ReadState current() override { return state; }
};
}

int main() {
    disk = Disk{};
    disk.live.bytes = R"({"name":"Lab","weblogin":"u","webpass":"dummy"})";
    disk.stage.missing = disk.next.missing = disk.decision.missing = true;
    assert(recoverLocalSettingsAtBoot(true));
    Authority authority;
    SettingsReadSession session(authority);
    ReadRequest request;
    request.binding = authority.state.binding;
    request.operation = Operation::ReadSettingsSafe;
    request.validEnvelope = true; // synthetic evidence independent of delivery
    request.sequence = 1;

    Wire wire;
    MqttDeliveryClient adapter(wire,session);
    auto& mqtt = adapter.mqtt();
    mqtt.setServer("fixture.invalid",1883).setSocketTimeout(1);
    const std::string topic = "fixture/read";
    const std::string message(140,'x'); // two-byte remaining length
    unsigned callbacks = 0;
    Delivery delivery = Delivery::Unknown;
    Result result = Result::Unavailable;
    bool wrongSize = false;
    bool observed = true;
    mqtt.setCallback([&](char* name,uint8_t* data,unsigned int length) {
        ++callbacks;
        if (observed) assert(!adapter.poll()); // no nested reads
        delivery = adapter.takeDelivery(name,length + (wrongSize ? 1 : 0));
        assert(adapter.takeDelivery(name,length) == Delivery::Unknown);
        if (topic != name) {
            assert(!strcmp(name,"fixture/classic"));
            assert(length == 5 && !memcmp(data,"HELLO",5));
            return;
        }
        assert(length == message.size() && !memcmp(data,message.data(),length));
        request.delivery = delivery;
        const auto before = disk.opens;
        SettingsSafe output;
        result = session.read(request,output);
        if (result == Result::Allow) {
            assert(!strcmp(output.json,R"({"name":"Lab"})"));
            assert(disk.opens > before);
        } else {
            assert(!output.length && disk.opens == before);
        }
    });
    assert(mqtt.connect("fixture"));
    assert(session.open(1000) == Result::Allow);
    assert(adapter.takeDelivery(topic.c_str(),message.size()) == Delivery::Unknown);
    wire.input = {MQTTPINGRESP,0};
    wire.publish(1,topic,message);
    wire.publish(0,topic,message);
    assert(adapter.poll() && !callbacks);
    assert(adapter.poll() && callbacks == 1 && delivery == Delivery::Retained);
    assert(result == Result::InvalidRequest);
    assert(adapter.poll() && callbacks == 2 && delivery == Delivery::NonRetained);
    assert(result == Result::Allow);
    assert(adapter.takeDelivery(topic.c_str(),message.size()) == Delivery::Unknown);
    wire.publish(0,topic,message);
    assert(adapter.poll() && result == Result::Replay);
    ++request.sequence;
    for (uint8_t flags : {2,10}) {
        wire.sent.clear();
        wire.publish(flags,topic,message);
        assert(adapter.poll() && delivery == Delivery::Unknown);
        assert(result == Result::InvalidRequest);
        assert(wire.sent == std::vector<uint8_t>({MQTTPUBACK,2,0,7}));
    }
    wrongSize = true;
    wire.publish(0,topic,message);
    assert(adapter.poll() && delivery == Delivery::Unknown && result == Result::InvalidRequest);
    wrongSize = false;
    wire.publish(0,topic,message);
    observed = false;
    assert(mqtt.loop() && delivery == Delivery::Unknown && result == Result::Expired);
    observed = true;
    assert(session.open(1000) == Result::Replay);
    request.binding.session = ++authority.state.binding.session;
    assert(session.open(1000) == Result::Allow);
    wire.publish(0,"fixture/classic","HELLO");
    assert(adapter.poll() && delivery == Delivery::NonRetained);
    const auto count = callbacks;
    wire.publish(0,topic,std::string(mqtt.getBufferSize(),'x'));
    assert(adapter.poll() && callbacks == count); // library skipped oversized frame
    wire.publish(0,topic,message);
    assert(adapter.poll() && callbacks == count+1 && result == Result::Allow);
    wire.publish(0,topic,message);
    wire.input.pop_back(); // connection stalls before the last byte
    assert(!adapter.poll() && !wire.online && callbacks == count+1);
    assert(adapter.takeDelivery(topic.c_str(),message.size()) == Delivery::Unknown);
    SettingsSafe afterTimeout;
    assert(session.read(request,afterTimeout) == Result::Expired);
    assert(mqtt.connect("fixture"));
    wire.publish(0,topic,message);
    assert(adapter.poll() && result == Result::Expired);
    std::puts("MQTT delivery: PubSubClient framing, retain, QoS, Classic, timeout and G2 passed");
}
