#pragma once
#include "RpcSettingsSnapshot.h"

#if IOTM_RPC_LOCAL_SETTINGS_RECOVERY
#include <string.h>

namespace iotm_rpc { namespace settings_protocol {

// Inner messages only. The authenticated channel must cover the exact route,
// direction, session and bytes. Never publish these plaintext buffers.
constexpr size_t maxTopic = 160;
constexpr size_t requestSize = 6;
constexpr size_t responseHeader = requestSize + 32;
constexpr uint8_t version = 1;
constexpr uint8_t get = 1;
constexpr uint8_t snapshot = 0x81;
constexpr uint8_t getConfigIndex = 2;
constexpr uint8_t configIndexSnapshot = 0x82;
constexpr size_t pageRequestSize = 12;
constexpr uint8_t getCatalog = 3;
constexpr uint8_t catalogSnapshot = 0x83;
constexpr uint8_t getBindings = 4;
constexpr uint8_t bindingsSnapshot = 0x84;

// Resolve locally from the authenticated session, never from the request.
struct Target {
    ReadBinding binding;
    const char* root = nullptr;
    const char* principal = nullptr;
};

struct Incoming {
    ReadBinding binding;
    bool verified = false;
    Delivery delivery = Delivery::Unknown;
    const char* topic = nullptr;
    size_t topicSize = 0;
    const uint8_t* bytes = nullptr;
    size_t size = 0;
};

struct Reply {
    char topic[maxTopic + 1] = {};
    uint8_t bytes[responseHeader + sizeof(SettingsSafe::json) - 1] = {};
    size_t size = 0;
};

inline bool segment(const char* value,size_t size) {
    if (!size || size > 100) return false;
    for (size_t i = 0; i < size; ++i) {
        const char c = value[i];
        if (!(c >= 'A' && c <= 'Z') && !(c >= 'a' && c <= 'z') &&
            !(c >= '0' && c <= '9') && c != '_' && c != '-') return false;
    }
    return true;
}

// Compare by exact byte length, including the leading slash. The response
// topic is built from trusted components only. There is no replyTo field.
template<size_t N, size_t M>
inline bool matchRoute(const Target& target,const Incoming& in,char (&reply)[maxTopic+1],
                       const char (&read)[N], const char (&result)[M]) {
    constexpr char middle[] = "/rpc/v1/";
    if (!target.root || !target.principal || !in.topic || target.root[0] != '/') return false;
    const size_t root = strnlen(target.root,maxTopic+1);
    const size_t actor = strnlen(target.principal,101);
    const size_t base = root + sizeof(middle)-1 + actor;
    if (base + sizeof(result)-1 > maxTopic || !segment(target.principal,actor) ||
        in.topicSize != base + sizeof(read)-1) return false;
    const char* split = static_cast<const char*>(memchr(target.root+1,'/',root-1));
    if (!split || !segment(target.root+1,split-target.root-1) ||
        !segment(split+1,target.root+root-split-1)) return false;
    if (memcmp(in.topic,target.root,root) ||
        memcmp(in.topic+root,middle,sizeof(middle)-1) ||
        memcmp(in.topic+base-actor,target.principal,actor) ||
        memcmp(in.topic+base,read,sizeof(read)-1)) return false;
    memcpy(reply,target.root,root);
    memcpy(reply+root,middle,sizeof(middle)-1);
    memcpy(reply+base-actor,target.principal,actor);
    memcpy(reply+base,result,sizeof(result));
    return true;
}

inline bool route(const Target& target,const Incoming& in,char (&reply)[maxTopic+1]) {
    return matchRoute(target,in,reply,"/settingsSafe/get","/settingsSafe/reply");
}

inline Result handle(SettingsReadSession& session,const Target& target,
                     const Incoming& in,Reply& out) {
    out = Reply{};
    if (!in.verified || !target.binding.matches(in.binding)) return Result::Unauthorized;
    if (!in.bytes || (in.size != requestSize && in.size != pageRequestSize) ||
        in.bytes[0] != version)
        return Result::InvalidRequest;
    ReadRequest request;
    request.binding = in.binding;
    request.delivery = in.delivery;
    for (size_t i = 2; i < requestSize; ++i)
        request.sequence = (request.sequence << 8) | in.bytes[i];
    if (!request.sequence) return Result::InvalidRequest;
    if ((in.bytes[1] == getCatalog || in.bytes[1] == getBindings) && in.size == pageRequestSize) {
        for (size_t i=6; i<10; ++i)
            request.generation = (request.generation << 8) | in.bytes[i];
        request.page = (uint16_t(in.bytes[10]) << 8) | in.bytes[11];
        if ((request.page == 0) != (request.generation == 0) ||
            request.page > 2*PageCounts::limit)
            return Result::InvalidRequest;
        if (in.bytes[1] == getBindings) {
            if (!matchRoute(target,in,out.topic,"/bindings/get","/bindings/reply")) return Result::InvalidRequest;
            request.operation = Operation::ReadBindings;
        } else {
            if (!matchRoute(target,in,out.topic,"/catalog/get","/catalog/reply")) return Result::InvalidRequest;
            request.operation = Operation::ReadCatalog;
        }
    } else if (in.bytes[1] == getConfigIndex && in.size == requestSize &&
               matchRoute(target,in,out.topic,"/configIndex/get","/configIndex/reply")) {
        request.operation = Operation::ReadConfigIndex;
    } else if (in.bytes[1] == get && in.size == requestSize && route(target,in,out.topic)) {
        request.operation = Operation::ReadSettingsSafe;
    } else return Result::InvalidRequest;
    request.validEnvelope = true;
    SettingsSafe data;
    const Result result = session.read(request,data);
    if (result != Result::Allow) {
        out = Reply{};
        return result;
    }
    out.bytes[0] = version;
    out.bytes[1] = request.operation == Operation::ReadBindings ? bindingsSnapshot :
        request.operation == Operation::ReadCatalog ? catalogSnapshot :
        request.operation == Operation::ReadConfigIndex ? configIndexSnapshot : snapshot;
    for (size_t i = 2; i < requestSize; ++i)
        out.bytes[i] = static_cast<uint8_t>(request.sequence >> (8*(requestSize-1-i)));
    memcpy(out.bytes+requestSize,data.revision,sizeof(data.revision));
    memcpy(out.bytes+responseHeader,data.json,data.length);
    out.size = responseHeader + data.length;
    return Result::Allow;
}
} } // namespace iotm_rpc::settings_protocol
#endif
