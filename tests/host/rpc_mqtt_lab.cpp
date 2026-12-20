// Synthetic device for run_rpc_mqtt_lab.py. The parent owns the loopback TLS
// socket. Only MQTT bytes cross the pipes, with one fresh process per epoch.
#include <poll.h>
#include <chrono>
#include <unistd.h>
#include "../../src/RpcSettingsBackend.cpp"
#include "settings_channel_fixture.h"
#include "RpcMqttDelivery.h"
#include "rename_lab.h"

namespace {
const std::string root = "/" + std::string(100,'x') + "/" + std::string(23,'y');
const char items[] = R"([{"id":"var","subtype":"Variable","type":"Reading"},{"id":"vbtn","subtype":"VButton","type":"Reading"},{"id":"log","subtype":"Loging","type":"Reading"}])";
const char widgets[] = R"([{"name":"text","widget":"anydata"},{"name":"toggle","widget":"toggle"},{"name":"chart1","widget":"chart"}])";
constexpr uint32_t generation = 3;
const char config[] = R"([{"id":"t1","subtype":"Variable","widget":"text","page":"Дом","val":23},{"id":"switch1","subtype":"VButton","widget":"toggle","page":"Дом"},{"id":"trend","subtype":"Loging","widget":"chart1","page":"История","logid":"t1"},{"id":"aux","subtype":"Variable","widget":"nil","extra":"not-exported"}])";
const std::string layout = R"([{"name":"text","widget":"anydata","topic":")" + root + R"(/t1","page":"Дом"},{"name":"toggle","widget":"toggle","topic":")" + root + R"(/switch1","page":"Дом"},{"name":"chart1","widget":"chart","topic":")" + root + R"(/trend","page":"История"},{"name":"inputDate","widget":"input","type":"date","topic":")" + root + R"(/trend-date","page":"История"}])";

bool copyField(char* dst,size_t capacity,const char* value) {
    if (!value || strlen(value) >= capacity) return false;
    memcpy(dst,value,strlen(value)+1);
    return true;
}
// G10 uses real elapsed time even while no requests arrive.
struct LabAuthority : Authority {
    using Clock = std::chrono::steady_clock;
    const Clock::time_point start = Clock::now();
    bool live = false;
    bool measureConfig(ConfigIndex& result) override {
        // A single immutable synthetic generation. Only byte counts leave it.
        if (!state.grant.configIndex) return false;
        result.generation = generation;
        result.items = sizeof(items)-1;
        result.widgets = sizeof(widgets)-1;
        result.config = sizeof(config)-1;
        result.layout = layout.size();
        result.scenario = sizeof("if onStart then t1 := 0")-1;
        return true;
    }
    bool catalogPage(uint16_t page, CatalogPage& out) override {
        if (!state.grant.catalog) return false;
        StaticJsonDocument<1024> modules, views;
        if (deserializeJson(modules,items) || deserializeJson(views,widgets)) return false;
        out.generation = generation;
        out.items = modules.size();
        out.widgets = views.size();
        if (!page || page > out.items + out.widgets) return true;
        const bool module = page <= out.items;
        const JsonObject row = module ? modules[page-1].as<JsonObject>()
            : views[page-1-out.items].as<JsonObject>();
        return copyField(out.id,sizeof(out.id),row[module?"id":"name"]) &&
            copyField(out.kind,sizeof(out.kind),row[module?"subtype":"widget"]) &&
            (!module || copyField(out.type,sizeof(out.type),row["type"]));
    }
    bool bindingPage(uint16_t page, BindingPage& out) override {
        if (!state.grant.bindings) return false;
        StaticJsonDocument<2048> instances, views;
        if (deserializeJson(instances,config) || deserializeJson(views,layout.c_str())) return false;
        out.generation = generation;
        out.items = instances.size();
        out.widgets = views.size();
        if (!page || page > out.items + out.widgets) return true;
        if (page <= out.items) {
            const JsonObject row = instances[page-1].as<JsonObject>();
            return copyField(out.id,sizeof(out.id),row["id"]) &&
                copyField(out.subtype,sizeof(out.subtype),row["subtype"]) &&
                copyField(out.name,sizeof(out.name),row["widget"]);
        }
        const JsonObject row = views[page-1-out.items].as<JsonObject>();
        const std::string topic = row["topic"] | "";
        const std::string prefix = root + "/";
        if (topic.compare(0,prefix.size(),prefix) || topic.find('/',prefix.size())!=std::string::npos)
            return false;
        out.date = row["widget"]=="chart" && row["type"]!="bar";
        return copyField(out.id,sizeof(out.id),topic.c_str()+prefix.size()) &&
            copyField(out.name,sizeof(out.name),row["name"]) &&
            copyField(out.widget,sizeof(out.widget),row["widget"]) &&
            copyField(out.tab,sizeof(out.tab),row["page"]);
    }
    ReadState current() override {
        if (live) state.nowMs = std::chrono::duration_cast<std::chrono::milliseconds>(
            Clock::now() - start).count();
        return Authority::current();
    }
};

bool controlBytes(uint8_t* p,size_t size) {
    while (size) {
        const auto n = ::read(3,p,size);
        if (n <= 0) return false;
        p += n;
        size -= n;
    }
    return true;
}

// Local lab owner only. The remote reader stays a viewer. No MQTT write route.
bool localName(char action,rename_lab::Editor& editor,SettingsReadSession& session,
               const ReadBinding& binding) {
    uint8_t length = 0, data[132];
    if (!controlBytes(&length,1) || length > sizeof(data) || !controlBytes(data,length))
        return false;
    if (session.checkBinding(binding) != Result::Allow) return true;
    rename_lab::Reply reply("INVALID");
    const auto bytes = reinterpret_cast<const char*>(data);
    if (action == 'S' && !length) reply = editor.execute('S');
    if (action == 'Q' && length == 32) reply = editor.execute('Q',std::string(bytes,32));
    if (action == 'W' && length > 36) {
        uint32_t base = 0;
        for (int i=0; i<4; ++i) base = (base << 8) | data[i];
        reply = editor.execute('W',std::string(bytes+4,32),base,std::string(bytes+36,length-36));
    }
    // Dedicated response pipe. No settings, names or receipts in logs.
    std::string output = std::string(reply.result)+" "+std::to_string(reply.revision)+" "+
        reply.name+"\n";
    return ::write(4,output.data(),output.size()) == static_cast<ssize_t>(output.size());
}

struct Pipe : Client {
    bool online = false;
    bool interactive = false;
    int connect(IPAddress,uint16_t) override { return 0; }
    int connect(const char*,uint16_t) override { online = true; return 1; }
    size_t write(uint8_t b) override { return write(&b,1); }
    size_t write(const uint8_t* data,size_t n) override {
        const auto written = ::write(STDOUT_FILENO,data,n);
        return written < 0 ? 0 : static_cast<size_t>(written);
    }
    int available() override {
        pollfd fd{STDIN_FILENO,POLLIN,0};
        const int ready = ::poll(&fd,1,interactive ? 1 : 5000);
        if (!ready && interactive) return 0;
        if (ready != 1 || !(fd.revents & POLLIN)) std::exit(2);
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
    const bool index = argc == 3 && !strcmp(argv[2],"--index");
    const bool catalog = argc == 3 && !strcmp(argv[2],"--catalog");
    const bool bindings = argc == 3 && !strcmp(argv[2],"--bindings");
    const bool paged = catalog || bindings;
    const bool settings = !index && !paged;
    const bool live = index || paged || (argc == 3 && !strcmp(argv[2],"--live"));
    assert(argc == 2 || live);
    const int epoch = std::atoi(argv[1]);
    assert(epoch >= 1 && epoch <= (live ? 192 : 21));
    disk = Disk{};
    std::string escaped;
    for (unsigned i=0;i<96;i++) escaped += "\\\"";
    disk.live.bytes = R"({"name":")" + escaped +
        R"(","timezone":-12,"weblogin":"u","webpass":"dummy"})";
    rename_lab::Editor editor;
    if (live && settings && !editor.boot()) return 7;
    disk.stage.missing = disk.next.missing = disk.decision.missing = true;
    assert(recoverLocalSettingsAtBoot(true));

    LabAuthority authority;
    authority.live = live;
    authority.state.grant.configIndex = index;
    authority.state.grant.settingsSafe = settings;
    authority.state.grant.catalog = catalog;
    authority.state.grant.bindings = bindings;
    authority.state.binding.session = epoch;
    SettingsReadSession session(authority,authority.owner);
    Pipe pipe;
    MqttDeliveryClient adapter(pipe,session);
    auto& mqtt = adapter.mqtt();
    settings_protocol::Target target;
    target.root = root.c_str();
    target.principal = "reader_1";
    target.binding = authority.state.binding;
    const std::string topic = root + "/rpc/v1/reader_1/" +
        (bindings ? "bindings/get" : catalog ? "catalog/get" : index ? "configIndex/get" : "settingsSafe/get");
    assert(topic.size() == (bindings ? 154u : catalog ? 153u : index ? 157u : 158u));
    sc::Workspace work;
    sc::EncryptedReply reply;
    unsigned count = 0;
    mqtt.setServer("fixture.invalid",8883).setCallback([&](char* name,uint8_t* data,unsigned n) {
        if (live && (topic != name || n != (paged ? 32u : 26u))) return;
        assert(topic == name && n == (paged ? 32u : 26u));
        const auto status = adapter.respond<HostAead>(target,name,data,n,work,reply);
        assert(!reply.size && !reply.topic[0]);
        // G11 accepts opaque browser records through the relay. Rejected
        // requests produce no reply and must not terminate the fixture.
        if (live && status != Result::Allow) return;
        assert(status == Result::Allow);
        ++count;
    });
    assert(mqtt.getBufferSize() == 256 && mqtt.connect("fixture-device"));
    assert(mqtt.subscribe(topic.c_str(),0) && adapter.poll()); // SUBACK
    ReadConsent prompt;
    assert(session.prepare(60000,prompt) == Result::Allow);
    assert(prompt.operation == authority.state.grant.operation());
    assert(session.checkBinding(target.binding) == Result::Disabled);
    auto approve = [&] {
        if (session.approve(prompt) != Result::Allow) return false;
        sc::Material material;
        material.binding = target.binding;
        uint8_t master[32], transcript[32];
        for (unsigned i=0;i<32;i++) { master[i] = i; transcript[i] = i + 32 + epoch; }
        assert(session_keys::derive(mac,master,transcript,material.keys));
        material.context[7] = epoch;
        const auto result = session.install(material);
        assertCleared(material);
        return result == Result::Allow;
    };
    if (live) {
        // Only the local parent has descriptor 3. Never parse control actions
        // from the MQTT stream. Service owner decisions before queued reads.
        std::fprintf(stderr,"PENDING\n");
        pipe.interactive = true;
        bool approved = false;
        const char* end = "EXPIRED";
        for (;;) {
            pollfd events[] = {{3,POLLIN,0},{STDIN_FILENO,POLLIN,0}};
            if (::poll(events,2,100) < 0) return 4;
            session.tick();
            if (session.checkBinding(target.binding) == Result::Expired) break;
            if (events[0].revents) {
                char action;
                if (::read(3,&action,1) != 1) return 5;
                if (settings && approved && (action == 'S' || action == 'W' || action == 'Q')) {
                    if (!localName(action,editor,session,target.binding)) return 8;
                    continue;
                }
                if (action == 'L') {
                    authority.owner.login = OwnerLogin{};
                    session.tick();
                    end = "CLOSED";
                    break;
                }
                if (action == (bindings ? 'B' : catalog ? 'C' : index ? 'I' : 'A') && !approved) {
                    if (!approve()) break;
                    approved = true;
                    std::fprintf(stderr,"READY\n");
                } else {
                    assert((action == 'D' && !approved) || (action == 'R' && approved));
                    end = approved ? "REVOKED" : "DENIED";
                    session.close();
                    break;
                }
            }
            // PubSubClient also sends keepalives when there is no traffic.
            if (!adapter.poll()) return 6;
        }
        assertCleared(session.material());
        assert(session.checkBinding(target.binding) == Result::Expired);
        if (!approved) assert(!count);
        std::fprintf(stderr,"%s\n",end);
        mqtt.disconnect();
        return 0;
    }
    assert(approve());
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
