#pragma once
#include "RpcSettingsSnapshot.h"

#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
#include "RpcSettingsChannel.h"
#include <PubSubClient.h>
#include <string.h>

namespace iotm_rpc {

namespace settings_channel {
// Only use with a freshly sealed G5 result. The caller must abort the
// transport on any failure, including a partial fixed header.
inline bool streamReply(PubSubClient& mqtt,const EncryptedReply& reply) {
    const size_t n = strnlen(reply.topic,sizeof(reply.topic));
    if (!n || n > protocol::maxTopic || !reply.size || reply.size > sizeof(reply.bytes) ||
        MQTT_MAX_HEADER_SIZE + 2 + n > mqtt.getBufferSize()) return false;
    return mqtt.beginPublish(reply.topic,reply.size,false) &&
           mqtt.write(reply.bytes,reply.size) == reply.size && mqtt.endPublish() == 1;
}
}

// Isolated adapter for PubSubClient 2.8 (one packet per loop, byte reads).
// Observe the same decrypted bytes as the parser. No peek, duplicated payload,
// socket ownership or changes to the installed library. Not wired to Classic.
class MqttDeliveryClient final : private Client {
public:
    MqttDeliveryClient(Client& wire, SettingsReadSession& session)
        : wire_(wire), session_(session), mqtt_(*this) {}
    ~MqttDeliveryClient() { session_.close(); }
    MqttDeliveryClient(const MqttDeliveryClient&) = delete;
    MqttDeliveryClient& operator=(const MqttDeliveryClient&) = delete;

    PubSubClient& mqtt() { return mqtt_; }

    // Call synchronously at entry to the dedicated settings callback. Both
    // buffers are caller-owned so they can stay off the ESP8266 stack.
    template<class Aead>
    Result respond(const settings_protocol::Target& target,
                   const char* topic,const uint8_t* payload,size_t size,
                   settings_channel::Workspace& work,settings_channel::EncryptedReply& reply) {
        settings_channel::Frame frame;
        frame.delivery = takeDelivery(topic,size);
        frame.topic = topic;
        frame.topicSize = topic ? strlen(topic) : 0;
        frame.bytes = payload;
        frame.size = size;
        auto result = settings_channel::receive<Aead>(session_,target,frame,work,reply);
        if (result == Result::Allow && !settings_channel::streamReply(mqtt_,reply)) {
            stop(); // never append MQTT packets to a truncated publish
            result = Result::Unavailable;
        }
        reply = settings_channel::EncryptedReply{};
        return result;
    }

    bool poll() {
        if (polling_) return false;
        session_.tick();
        frame_ = Frame{};
        polling_ = true;
        const bool ok = mqtt_.loop();
        polling_ = false;
        // PubSubClient can return true after a partial packet times out.
        // Never let the next poll treat a continuation as a new header.
        if (frame_.failed || (frame_.bytes && !frame_.complete())) {
            stop();
            return false;
        }
        if (!ok) session_.close();
        else session_.tick(); // a blocking read can span the deadline
        return ok;
    }

    // Call once at callback entry with the original topic and payload size.
    // Only unambiguous QoS 0 deliveries are eligible for the G2 reader.
    Delivery takeDelivery(const char* topic, size_t payloadBytes) {
        if (!polling_ || frame_.taken || !frame_.complete()) return Delivery::Unknown;
        frame_.taken = true;
        if (!topic || !*topic || !wire_.connected() ||
            (frame_.header & 0xf0) != MQTTPUBLISH) return Delivery::Unknown;
        if (frame_.header & 1) return Delivery::Retained;
        if (frame_.header != MQTTPUBLISH || frame_.remaining < 3 ||
            payloadBytes > frame_.remaining - 3 ||
            strlen(topic) != frame_.remaining - 2 - payloadBytes) return Delivery::Unknown;
        return Delivery::NonRetained;
    }

private:
    struct Frame {
        uint32_t bytes = 0;
        uint32_t remaining = 0;
        uint8_t header = 0;
        uint8_t headerSize = 0;
        bool failed = false;
        bool taken = false;

        void observe(int value) {
            if (value < 0 || value > 255) failed = true;
            if (failed) return;
            ++bytes;
            if (bytes == 1) {
                header = static_cast<uint8_t>(value);
            } else if (!headerSize) {
                const uint32_t digit = value & 127;
                remaining |= digit << (7 * (bytes - 2));
                if (!(value & 128)) {
                    headerSize = static_cast<uint8_t>(bytes);
                    if (bytes > 2 && !digit) failed = true;
                } else if (bytes == 5) failed = true;
            }
        }
        bool complete() const {
            return !failed && headerSize && bytes == remaining + headerSize;
        }
    };

    Client& wire_;
    SettingsReadSession& session_;
    PubSubClient mqtt_;
    Frame frame_;
    bool polling_ = false;

    int read() override {
        const int value = wire_.read();
        if (polling_) frame_.observe(value);
        else session_.close(); // CONNACK or a loop outside the observed path
        return value;
    }
    int read(uint8_t* buffer, size_t size) override {
        session_.close();
        if (polling_) frame_.failed = true; // unsupported parser contract
        return wire_.read(buffer,size);
    }
    int connect(IPAddress ip,uint16_t port) override {
        session_.close();
        return wire_.connect(ip,port);
    }
    int connect(const char* host,uint16_t port) override {
        session_.close();
        return wire_.connect(host,port);
    }
    size_t write(uint8_t byte) override { return wire_.write(byte); }
    size_t write(const uint8_t* data,size_t size) override { return wire_.write(data,size); }
    int available() override { return wire_.available(); }
    int peek() override { return wire_.peek(); }
    void flush() override { wire_.flush(); }
    void stop() override {
        session_.close();
        if (polling_) frame_.failed = true;
        wire_.stop();
    }
    uint8_t connected() override { return wire_.connected(); }
    operator bool() override { return static_cast<bool>(wire_); }
};
} // namespace iotm_rpc
#endif
