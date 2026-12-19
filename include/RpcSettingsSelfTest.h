#pragma once
#include "LocalSettingsMode.h"
#if IOTM_RPC_SETTINGS_SELFTEST
#include "RpcSettingsChannel.h"

namespace iotm_rpc { namespace settings_test {
namespace channel = settings_channel;

// Public G6 interoperability vector, first read on connection one.
// Use only in this isolated RAM session. No provisioned identity or socket.
struct Probe final : ReadAuthority, LocalOwnerAuthority {
    SettingsDiagnosticInput input;
    SettingsReadSession session{*this,*this,input};
    channel::Material handoff;
    channel::Workspace work;
    channel::EncryptedReply reply;
    ReadState state;
    ReadConsent prompt;
    uint32_t deriveUs = 0;
    uint32_t readUs = 0;

    Probe() {
        state.binding.device = state.grant.device = 1;
        state.binding.principal = state.grant.principal = 2;
        state.binding.connection = state.binding.session = 1;
        state.grant.revision = 1;
        state.grant.role = ReadRole::Viewer;
        state.grant.settingsSafe = state.cleanSession = true;
        state.deviceTlsVerified = state.clientWssVerified = true;
        state.authenticatedPrivateSession = state.brokerRejectsRetainedRequests = true;
    }
    ReadState current() override { return state; }
    OwnerIdentity registeredOwner() override {
        OwnerIdentity owner;
        owner.device = 1;
        owner.subject = 3;
        owner.credentialRevision = 1;
        return owner;
    }
    OwnerLogin currentLogin() override {
        OwnerLogin login;
        login.identity = registeredOwner();
        login.generation = 1;
        login.source = LoginSource::LocalOwner;
        return login;
    }
    static bool cleared(const channel::Material& data) {
        for (auto byte : data.context) if (byte) return false;
        return !data.binding.session && !session_keys::nonzero(data.keys.clientToDevice) &&
            !session_keys::nonzero(data.keys.deviceToClient);
    }

    template<class Aead, class Mac, class Clock>
    const char* run(Mac mac, Clock now) {
        static const char root[] = "/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/yyyyyyyyyyyyyyyyyyyyyyy";
        static const char topic[] = "/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx/yyyyyyyyyyyyyyyyyyyyyyy/rpc/v1/reader_1/settingsSafe/get";
        static const uint8_t packet[] = {
            0x00,0x00,0x00,0x01,0x31,0xd3,0xde,0x12,0xcb,0x37,0x02,0x8b,0xfa,0xc9,0xc9,0x69,
            0x17,0x62,0x11,0xdd,0xc8,0x52,0xd0,0x18,0x8b,0x5a
        };
        static const uint8_t expected[] = {
            0x00,0x00,0x00,0x01,0x3f,0xf9,0xbd,0x4a,0xe1,0x8d,0xe3,0xe2,0x65,0xfd,0x70,0xb3,
            0x8f,0x19,0xcf,0x83,0x99,0x16,0x68,0xb8,0x67,0x6f,0xd2,0x80,0x1e,0x29,0x98,0xf6,
            0x45,0xd8,0xaa,0x67,0xd9,0x1e,0x26,0x76,0x82,0xa4,0x9a,0x35,0xa0,0xc9,0x84,0xdc,
            0x50,0x71,0x03,0xca,0xf5,0x82,0x1a,0x28,0x91,0xc6,0x1f,0x66,0xf5,0x2e,0x8d,0x0f,
            0x2e,0x0b,0x41,0x0e,0x65,0x1b,0x47,0xab,0x18,0x87,0x42,0x64,0x46,0xa6,0x45,0x3b,
            0x6a,0x12,0xcb,0xe1,0x35,0x52,0x42,0x5b,0x0e,0x68,0xc4,0x06,0x7d,0x10,0xeb,0xc8,
            0xa5,0x3e,0x27,0x96,0xfb,0x67,0x23,0x95,0xc7,0xed,0x36,0x8e,0x46,0xeb,0x82,0x20,
            0xdc,0x9d,0x90,0xad,0x06,0xe4,0x4a,0x60,0xc1,0xd0,0xd4,0xfe,0xce,0xee,0xd6,0xc3,
            0x85,0x43,0x42,0x19,0x98,0x56,0xdd,0x02,0x2d,0x7d,0x1e,0x53,0x67,0x75,0xb8,0x5d,
            0x65,0x91,0xe9,0x0a,0x07,0x41,0xf5,0xb7,0x68,0x36,0xa5,0xf3,0xf3,0x88,0x64,0x64,
            0x6c,0x1c,0x48,0x06,0x3a,0x18,0x96,0x49,0xf3,0xaf,0x0e,0x33,0xdc,0x3b,0x54,0x48,
            0x29,0xdf,0x88,0x82,0xff,0x99,0x3e,0x8e,0x92,0x5a,0xb2,0x17,0xf7,0x55,0xa7,0xce,
            0xf9,0x7a,0x7d,0xe6,0x07,0xf6,0x87,0x39,0x91,0xa6,0x44,0x82,0x22,0xd4,0x35,0xe3,
            0x09,0x54,0x1d,0x08,0x5d,0xae,0x81,0x01,0xd6,0xd4,0xfc,0xea,0x51,0x1f,0x15,0x8e,
            0xcf,0x63,0xc5,0x65,0x27,0x8c,0xdc,0x84,0xcb,0xd0,0x6a,0xdc,0x6a,0xf3,0xa6,0xb7,
            0x91,0xe4,0xdb,0x0e,0x52,0x32,0xb2,0x39,0x1c,0x97,0xf2,0x60,0xea,0x6a,0xbb,0xff,
            0x5a,0x2e,0x7e,0x5f,0xb0,0x4b,0x30,0x63,0x22,0x4e,0xd0,0x58,0x8c,0x5e,0xa1,0xf6,
            0xf2,0x84,0x7f,0xdb
        };
        static_assert(sizeof(packet) == 26 && sizeof(expected) == 276,"G6 vector");
        settings_protocol::Target target;
        target.root = root;
        target.principal = "reader_1";
        target.binding = state.binding;
        channel::Frame frame;
        frame.delivery = Delivery::NonRetained;
        frame.topic = topic;
        frame.topicSize = sizeof(topic)-1;
        frame.bytes = packet;
        frame.size = sizeof(packet);

        if (session.prepare(60000,prompt) != Result::Allow ||
            channel::receive<Aead>(session,target,frame,work,reply) != Result::Disabled ||
            reply.size || session.approve(prompt) != Result::Allow) return "CONSENT";

        uint8_t master[32], transcript[32];
        for (unsigned i=0; i<32; ++i) { master[i] = i; transcript[i] = i + 33; }
        handoff.binding = target.binding;
        handoff.context[7] = 1;
        const uint32_t start = now();
        const bool ok = session_keys::derive(mac,master,transcript,handoff.keys);
        deriveUs = now() - start;
        session_keys::clear(master,sizeof(master));
        session_keys::clear(transcript,sizeof(transcript));
        if (!ok || session.install(handoff) != Result::Allow || !cleared(handoff)) return "HANDOFF";

        const uint32_t before = now();
        const auto result = channel::receive<Aead>(session,target,frame,work,reply);
        readUs = now() - before;
        if (result != Result::Allow || reply.size != sizeof(expected) ||
            strlen(reply.topic) != settings_protocol::maxTopic ||
            memcmp(reply.bytes,expected,sizeof(expected))) return "VECTOR";
        if (channel::receive<Aead>(session,target,frame,work,reply) != Result::Replay ||
            reply.size || reply.topic[0]) return "REPLAY";
        state.nowMs = 60000;
        session.tick();
        if (!cleared(session.material()) ||
            session.checkBinding(target.binding) != Result::Expired) return "EXPIRY";
        return "PASS";
    }
};
} } // namespace iotm_rpc::settings_test
#endif
