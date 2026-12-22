#pragma once
#include "LocalScenarioMode.h"
#include "LocalScenarioCoordinator.h"
#include <stdio.h>

#if IOTM_LOCAL_SCENARIO_J2
namespace iotm_rpc { namespace scenario {

using PreviewReply=char[64];

// Wire names are independent of enum ordering. Never echo source fragments.
inline const char* previewLabel(const Preview& report) {
    switch (report.code) {
        case PreviewCode::Valid: return "valid";
        case PreviewCode::Conflict: return "conflict";
        case PreviewCode::Storage: return "storage";
        case PreviewCode::Size: return "size";
        case PreviewCode::ContentMismatch: return "mismatch";
        case PreviewCode::Encoding: return "encoding";
        case PreviewCode::Resources: return "resources";
        case PreviewCode::Limit: return "limit";
        case PreviewCode::Binding:
            switch (report.binding) {
                case BindingError::Missing: return "missing";
                case BindingError::Ambiguous: return "ambiguous";
                case BindingError::Remote: return "remote";
                case BindingError::Reserved: return "reserved";
                case BindingError::UnknownCommand: return "command";
                case BindingError::Arity: return "arity";
                case BindingError::Argument: return "argument";
                case BindingError::Assignment: return "assignment";
                case BindingError::Changed: return "changed";
                default: return "blocked";
            }
        case PreviewCode::Syntax:
            switch (report.problem) {
                case ParseProblem::ExpectedIf: return "if";
                case ParseProblem::ExpectedThen: return "then";
                case ParseProblem::ExpectedCommand: return "method";
                case ParseProblem::ExpectedOpenParen: return "open";
                case ParseProblem::ExpectedCloseParen: return "close";
                case ParseProblem::ArgumentSeparator: return "separator";
                case ParseProblem::ExpectedCloseBlock: return "block";
                case ParseProblem::InvalidNumber: return "number";
                case ParseProblem::UnclosedString: return "quote";
                default: return "syntax";
            }
        default: return "blocked";
    }
}

inline int hexDigit(uint8_t c) {
    if (c>='0' && c<='9') return c-'0';
    if (c>='a' && c<='f') return 10+c-'a';
    return -1;
}

inline bool readDigest(const uint8_t* p,Digest& out) {
    for (auto& byte:out.bytes) {
        const int a=hexDigit(*p++),b=hexDigit(*p++);
        if (a<0 || b<0) return false;
        byte=static_cast<uint8_t>(16*a+b);
    }
    return *p=='|';
}

// One already assembled text frame after /scncheck|. No stored per-client
// draft, chunks, replay queue, command dispatch or filename parameter.
template<class Owner>
bool previewFrame(Owner& owner,bool protectedWeb,bool authenticated,
                  const uint8_t* data,size_t n,PreviewReply& reply) {
    constexpr size_t prefix=17+3*65;
    if (!protectedWeb || !authenticated || !data || n<=prefix ||
        n>prefix+maxProgramBytes || data[16]!='|') return false;
    for (unsigned i=0;i<16;++i) if (hexDigit(data[i])<0) return false;
    Revision base;
    Digest draft;
    if (!readDigest(data+17,base.config) || !readDigest(data+82,base.scenario) ||
        !readDigest(data+147,draft)) return false;
    const Preview report=owner.preview(base,draft,data+prefix,n-prefix);
    const int size=snprintf(reply,sizeof(reply),"/scncheck|%.16s|%s|%d",
                            reinterpret_cast<const char*>(data),previewLabel(report),report.line);
    return size>0 && static_cast<size_t>(size)<sizeof(reply);
}

#if IOTM_LOCAL_SCENARIO_J4
bool previewAvailable();
bool localPreview(bool protectedWeb,bool authenticated,const uint8_t* data,size_t n,PreviewReply& reply);
#endif
}}  // namespace iotm_rpc::scenario
#endif
