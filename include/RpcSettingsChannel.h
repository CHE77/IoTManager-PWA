#pragma once
#include "RpcSettingsProtocol.h"
#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
#include "RpcSessionKeys.h"

namespace iotm_rpc { namespace settings_channel {
namespace protocol = settings_protocol;
constexpr size_t counterBytes = 4;
constexpr size_t tagBytes = 16;
constexpr size_t overhead = counterBytes + tagBytes;

// Trusted handoff only. One fresh authenticated session, two dedicated
// direction keys, one writer per direction. Never populate from a packet.
struct Material {
    ReadBinding binding;
    session_keys::Keys keys;
    uint8_t context[8] = {};
    Material() = default;
    Material(const Material&) = delete;
    Material& operator=(const Material&) = delete;
    ~Material() { clear(); }
    void clear() {
        session_keys::clear(&keys,sizeof(keys));
        binding = ReadBinding{};
        session_keys::clear(context,sizeof(context));
    }
};

// Called synchronously by the local owner on denial, logout or revocation.
inline void revoke(SettingsReadSession& session, Material& material) {
    session.close();
    material.clear();
}

struct Frame {
    Delivery delivery = Delivery::Unknown;
    const char* topic = nullptr;
    size_t topicSize = 0;
    const uint8_t* bytes = nullptr;
    size_t size = 0;
};
struct EncryptedReply {
    char topic[protocol::maxTopic+1] = {};
    uint8_t bytes[sizeof(protocol::Reply::bytes)+overhead] = {};
    size_t size = 0;
};

// Caller-owned workspace. Keep the projection off the MCU call stack.
struct Workspace {
    uint8_t request[protocol::requestSize] = {};
    protocol::Reply response;
    void wipe() {
        session_keys::clear(request,sizeof(request));
        session_keys::clear(&response,sizeof(response));
    }
};

// Aead uses the platform AES-256-GCM library. Input/output are disjoint.
// The 16-byte tag immediately follows the ciphertext. No network side effects.
template<class Aead>
Result receive(SettingsReadSession& session,const protocol::Target& target,
               const Material& material,const Frame& frame,Workspace& work,
               EncryptedReply& out) {
    out = EncryptedReply{};
    struct Wipe {
        Workspace& work;
        ~Wipe() { work.wipe(); }
    } wipe{work};
    if (frame.delivery != Delivery::NonRetained || !frame.topic || !frame.topicSize ||
        frame.topicSize > protocol::maxTopic || !frame.bytes ||
        frame.size != protocol::requestSize + overhead) return Result::InvalidRequest;
    const auto& keys = material.keys;
    if (!material.binding.matches(target.binding) ||
        !session_keys::nonzero(keys.clientToDevice) || !session_keys::nonzero(keys.deviceToClient) ||
        !memcmp(keys.clientToDevice,keys.deviceToClient,session_keys::keyBytes))
        return Result::Unauthorized;
    const auto active = session.checkBinding(material.binding);
    if (active != Result::Allow) return active;

    // NIST SP 800-38D 8.2.1. The context is fixed per session and the
    // invocation field is the same strictly increasing G4 sequence.
    uint8_t iv[12];
    memcpy(iv,material.context,sizeof(material.context));
    memcpy(iv+sizeof(material.context),frame.bytes,counterBytes);
    if (!Aead::process(false,keys.clientToDevice,iv,frame.topic,frame.topicSize,
                       frame.bytes+counterBytes,protocol::requestSize,work.request))
        return Result::Unauthorized;
    if (memcmp(work.request+2,frame.bytes,counterBytes)) return Result::InvalidRequest;

    protocol::Incoming in;
    in.binding = material.binding;
    in.delivery = frame.delivery;
    in.topic = frame.topic;
    in.topicSize = frame.topicSize;
    in.bytes = work.request;
    in.size = sizeof(work.request);
    in.verified = true;
    const auto status = protocol::handle(session,target,in,work.response);
    if (status != Result::Allow) return status;

    // G2 has consumed the sequence even if sealing or the final check fails.
    // Never regenerate or cache a response for the same invocation.
    const auto& response = work.response;
    if (!Aead::process(true,keys.deviceToClient,iv,response.topic,strlen(response.topic),
                       response.bytes,response.size,out.bytes+counterBytes)) {
        out = EncryptedReply{};
        return Result::Unavailable;
    }
    const auto finalCheck = session.checkBinding(material.binding);
    if (finalCheck != Result::Allow) {
        out = EncryptedReply{};
        return finalCheck;
    }
    memcpy(out.bytes,iv+sizeof(material.context),counterBytes);
    memcpy(out.topic,response.topic,strlen(response.topic)+1);
    out.size = response.size + overhead;
    return Result::Allow;
}
} } // namespace iotm_rpc::settings_channel
#endif
