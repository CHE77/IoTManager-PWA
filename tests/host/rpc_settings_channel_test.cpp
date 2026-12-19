// Public synthetic session only. Exercise G5 -> G4 -> G2 -> E2 without sockets.
#include "../../src/RpcSettingsBackend.cpp"
#include "RpcSettingsChannel.h"
#include <openssl/evp.h>
#include <openssl/hmac.h>
#include <cassert>
#include <cstdio>
#include <string>

using namespace iotm_rpc;
namespace sc = iotm_rpc::settings_channel;
namespace {
struct HostAead {
    static bool process(bool seal,const uint8_t* key,const uint8_t* iv,
                        const char* topic,size_t topicSize,const uint8_t* input,
                        size_t size,uint8_t* output) {
        auto* ctx = EVP_CIPHER_CTX_new();
        assert(ctx);
        int n = 0, end = 0;
        const auto aad = reinterpret_cast<const uint8_t*>(topic);
        const bool ok = EVP_CipherInit_ex(ctx,EVP_aes_256_gcm(),nullptr,key,iv,seal) == 1 &&
            EVP_CipherUpdate(ctx,nullptr,&n,aad,topicSize) == 1 &&
            EVP_CipherUpdate(ctx,output,&n,input,size) == 1 && n == int(size) &&
            (seal || EVP_CIPHER_CTX_ctrl(ctx,EVP_CTRL_GCM_SET_TAG,16,
                                         const_cast<uint8_t*>(input+size)) == 1) &&
            EVP_CipherFinal_ex(ctx,output+n,&end) == 1 && !end &&
            (!seal || EVP_CIPHER_CTX_ctrl(ctx,EVP_CTRL_GCM_GET_TAG,16,output+size) == 1);
        EVP_CIPHER_CTX_free(ctx);
        return ok;
    }
};

struct Authority : ReadAuthority {
    ReadState state;
    unsigned samples = 0, revokeAt = 0;
    Authority() {
        state.localOptIn = state.deviceTlsVerified = state.clientWssVerified = true;
        state.authenticatedPrivateSession = state.cleanSession = true;
        state.brokerRejectsRetainedRequests = true;
        state.binding.device = state.grant.device = 1;
        state.binding.principal = state.grant.principal = 2;
        state.binding.connection = 3;
        state.binding.session = 4;
        state.grant.revision = 5;
        state.grant.role = ReadRole::Viewer;
        state.grant.settingsSafe = true;
    }
    ReadState current() override {
        if (++samples == revokeAt) state.localOptIn = false;
        return state;
    }
};

bool mac(const uint8_t* key,const uint8_t* msg,size_t n,uint8_t* out) {
    unsigned len = 0;
    return HMAC(EVP_sha256(),key,32,msg,n,out,&len) && len == 32;
}
struct Fixture {
    Authority authority;
    SettingsReadSession session{authority};
    settings_protocol::Target target;
    sc::Material material;
    sc::Workspace work;
    sc::EncryptedReply reply;
    sc::Frame frame;
    uint8_t packet[settings_protocol::requestSize + sc::overhead] = {};
    Fixture() {
        target.root = "/Lab/Board-1";
        target.principal = "reader_1";
        target.binding = material.binding = authority.state.binding;
        uint8_t master[32], transcript[32];
        for (unsigned i=0; i<32; ++i) { master[i]=i; transcript[i]=32+i; }
        assert(session_keys::derive(mac,master,transcript,material.keys));
        for (unsigned i=0; i<8; ++i) material.context[i]=i;
        assert(session.open(1000) == Result::Allow);
        frame.delivery = Delivery::NonRetained;
        frame.topic = "/Lab/Board-1/rpc/v1/reader_1/settingsSafe/get";
        frame.topicSize = strlen(frame.topic);
        frame.bytes = packet;
        frame.size = sizeof(packet);
        const char vector[] = "010203046103b6642687a6c4fbd90e4fad4f725dc9d563fc9877";
        for (size_t i=0; i<sizeof(packet); ++i) {
            unsigned v;
            assert(std::sscanf(vector+2*i,"%2x",&v)==1);
            packet[i]=static_cast<uint8_t>(v);
        }
    }
    void check(Result expected,bool storage=false) {
        const auto before = disk;
        reply.bytes[0] = 1;
        reply.size = 1;
        assert(sc::receive<HostAead>(session,target,material,frame,work,reply) == expected);
        for (auto v : work.request) assert(!v);
        for (auto v : work.response.bytes) assert(!v);
        assert(!work.response.size && !work.response.topic[0]);
        assert(disk.mutations == before.mutations && disk.publications == before.publications);
        assert((disk.opens > before.opens) == storage);
        if (!storage) assert(disk.lookups == before.lookups);
        if (expected != Result::Allow) {
            assert(!reply.size && !reply.topic[0]);
            for (auto v : reply.bytes) assert(!v);
        }
    }
};
}

int main() {
    disk = Disk{};
    disk.live.bytes = R"({"name":"Узел","timezone":2,"weblogin":"u","webpass":"dummy"})";
    disk.stage.missing = disk.next.missing = disk.decision.missing = true;
    assert(recoverLocalSettingsAtBoot(true));
    Fixture f;
    for (auto d : {Delivery::Unknown,Delivery::Retained}) {
        f.frame.delivery = d;
        f.check(Result::InvalidRequest);
    }
    f.frame.delivery = Delivery::NonRetained;
    --f.frame.size;
    f.check(Result::InvalidRequest);
    ++f.frame.size;
    ++f.material.binding.connection;
    f.check(Result::Unauthorized);
    --f.material.binding.connection;
    auto original = f.frame.topic;
    f.frame.topic = "/Lab/Board-2/rpc/v1/reader_1/settingsSafe/get";
    f.check(Result::Unauthorized);
    f.frame.topic = original;
    for (unsigned i : {0u,4u,25u}) {
        f.packet[i] ^= 1;
        f.check(Result::Unauthorized);
        f.packet[i] ^= 1;
    }
    f.check(Result::Allow,true);
    assert(!strcmp(f.reply.topic,"/Lab/Board-1/rpc/v1/reader_1/settingsSafe/reply"));
    const char expected[] = "01020304aabdbbfbed1a2263a0cdec5dfa5b09bb02a8e3836f76198b13d5f0487a4a2e251e2b56288e9402d2bc74bcf9fa070f19cda55e402f518a4c57c77c167546e98c324549cea718ad79c805e605489dd5e338b2d0b211b5";
    assert(2*f.reply.size == sizeof(expected)-1);
    for (size_t i=0; i<f.reply.size; ++i) {
        unsigned v;
        assert(std::sscanf(expected+2*i,"%2x",&v)==1 && f.reply.bytes[i]==v);
    }
    f.check(Result::Replay);
    f.authority.state.nowMs = 1000;
    f.check(Result::Expired);
    Fixture revoked;
    revoked.authority.revokeAt = revoked.authority.samples + 4; // after sealing
    revoked.check(Result::Disabled,true);
    revoked.check(Result::Expired);
    Fixture closed;
    closed.session.close();
    closed.check(Result::Expired);
    closed.material.clear();
    assert(!session_keys::nonzero(closed.material.keys.clientToDevice));
    assert(!session_keys::nonzero(closed.material.keys.deviceToClient));
    closed.check(Result::Unauthorized);
    std::puts("SettingsSafe G5 authenticated records, exact topic, lifecycle and cleanup passed");
}
