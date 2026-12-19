// Synthetic device for run_rpc_mqtt_lab.py. The parent owns the loopback TLS
// socket. Only MQTT bytes cross the pipes, with one fresh process per epoch.
#include <poll.h>
#include <unistd.h>
#include "../../src/RpcSettingsBackend.cpp"
#include "settings_channel_fixture.h"
#include "RpcMqttDelivery.h"

namespace {
struct Pipe : Client {
    bool online = false;
    int connect(IPAddress,uint16_t) override { return 0; }
    int connect(const char*,uint16_t) override { online = true; return 1; }
    size_t write(uint8_t b) override { return write(&b,1); }
    size_t write(const uint8_t* data,size_t n) override {
        const auto written = ::write(STDOUT_FILENO,data,n);
        return written < 0 ? 0 : static_cast<size_t>(written);
    }
    int available() override {
        pollfd fd{STDIN_FILENO,POLLIN,0};
        if (::poll(&fd,1,5000) != 1 || !(fd.revents & POLLIN)) std::exit(2);
        return 1;
    }
    int read() override {
        uint8_t b;
        if (::read(STDIN_FILENO,&b,1) != 1) std::exit(3);
        return b;
    }
    int read(uint8_t*,size_t) override { std::abort(); }
    int peek() override { std::abort(); }
    void flush() override {}
    void stop() override { online = false; }
    uint8_t connected() override { return online; }
    operator bool() override { return online; }
};
}

int main(int argc,char** argv) {
    assert(argc == 2);
    const int epoch = std::atoi(argv[1]);
    assert(epoch >= 1 && epoch <= 21);
    disk = Disk{};
    std::string escaped;
    for (unsigned i=0;i<96;i++) escaped += "\\\"";
    disk.live.bytes = R"({"name":")" + escaped +
        R"(","timezone":-12,"weblogin":"u","webpass":"dummy"})";
    disk.stage.missing = disk.next.missing = disk.decision.missing = true;
    assert(recoverLocalSettingsAtBoot(true));

    Authority authority;
    authority.state.binding.session = epoch;
    SettingsReadSession session(authority,authority.owner);
    Pipe pipe;
    MqttDeliveryClient adapter(pipe,session);
    auto& mqtt = adapter.mqtt();
    settings_protocol::Target target;
    const std::string root = "/" + std::string(100,'x') + "/" + std::string(23,'y');
    target.root = root.c_str();
    target.principal = "reader_1";
    target.binding = authority.state.binding;
    const std::string topic = root + "/rpc/v1/reader_1/settingsSafe/get";
    assert(topic.size() == 158);
    sc::Workspace work;
    sc::EncryptedReply reply;
    unsigned count = 0;
    mqtt.setServer("fixture.invalid",8883).setCallback([&](char* name,uint8_t* data,unsigned n) {
        assert(topic == name && n == 26);
        assert(adapter.respond<HostAead>(target,name,data,n,work,reply) == Result::Allow);
        assert(!reply.size && !reply.topic[0]);
        ++count;
    });
    assert(mqtt.getBufferSize() == 256 && mqtt.connect("fixture-device"));
    assert(mqtt.subscribe(topic.c_str(),0) && adapter.poll()); // SUBACK
    ReadConsent prompt;
    assert(session.prepare(60000,prompt) == Result::Allow);
    assert(session.checkBinding(target.binding) == Result::Disabled);
    assert(session.approve(prompt) == Result::Allow); // simulated local owner
    sc::Material material;
    material.binding = target.binding;
    uint8_t master[32], transcript[32];
    for (unsigned i=0;i<32;i++) { master[i] = i; transcript[i] = i + 32 + epoch; }
    assert(session_keys::derive(mac,master,transcript,material.keys));
    material.context[7] = epoch;
    assert(session.install(material) == Result::Allow);
    assertCleared(material);
    std::fprintf(stderr,"READY\n");
    for (unsigned i=0;i<2;i++) assert(adapter.poll() && count == i+1);
    assert(mqtt.getBufferSize() == 256);
    if (epoch % 3 == 0) authority.owner.login = OwnerLogin{};
    if (epoch % 3 == 1) authority.state.nowMs += 60000;
    if (epoch % 3 != 2) {
        session.tick();
        assertCleared(session.material());
    }
    mqtt.disconnect();
    assertCleared(session.material());
    assert(session.checkBinding(target.binding) == Result::Expired);
}
