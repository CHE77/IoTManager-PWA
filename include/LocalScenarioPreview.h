#pragma once
#include "LocalScenarioTransaction.h"
#include "LocalScenarioBindings.h"

#if IOTM_LOCAL_SCENARIO_J2
namespace iotm_rpc { namespace scenario {

constexpr size_t maxProgramBytes=8192;

// Internal result, never a wire struct or permission to apply a draft.
enum class PreviewCode : uint8_t {
    Blocked, Valid, Conflict, Size, ContentMismatch, Encoding, Syntax,
    Limit, Binding, Resources, Storage
};
struct Preview {
    PreviewCode code;
    int line;
    BindingError binding;
    ParseProblem problem;
    Preview(PreviewCode status,int row=0,BindingError detail=BindingError::None,
            ParseProblem cause=ParseProblem::None)
        :code(status),line(row),binding(detail),problem(cause) {}
};

inline size_t leadingBom(const uint8_t* bytes,size_t n) {
    return n>=3 && !memcmp(bytes,"\xef\xbb\xbf",3) ? 3 : 0;
}

// The parser consumes the same UTF-8 subset from RAM and LittleFS.
class ProgramUtf8 {
    uint8_t continuation=0, low=0x80, high=0xbf;
public:
    bool validByte(uint8_t c) {
        if (continuation) {
            if (c<low || c>high) return false;
            low=0x80; high=0xbf;
            --continuation;
            return true;
        }
        if (c<0x80) return c!=0;
        if (c<0xc2 || c>0xf4) return false;
        continuation=c<0xe0 ? 1 : c<0xf0 ? 2 : 3;
        if (c==0xe0) low=0xa0;
        if (c==0xed) high=0x9f;
        if (c==0xf0) low=0x90;
        if (c==0xf4) high=0x8f;
        return true;
    }
    bool complete() const { return !continuation; }
};

// Borrow the immutable frame for one synchronous call. The caller owns
// framing, controller/session binding and lifetime through return.
class DraftInput final : public CandidateInput {
    const uint8_t* data;
    size_t size, pos=0;
public:
    DraftInput(const uint8_t* bytes,size_t length):data(bytes),size(length) {}

    template<class Hash>
    Preview check(const Digest& target) {
        if (!data || !size || size>maxProgramBytes) return {PreviewCode::Size};
        // Verify the complete frame before returning a diagnostic, even
        // when the grammar would have stopped on the very first token.
        Hash hash;
        Digest actual;
        if (!hash.update(data,size) || !hash.finish(actual)) return {PreviewCode::Resources};
        if (!(actual==target)) return {PreviewCode::ContentMismatch};
        ProgramUtf8 utf8;
        int line=1;
        pos=leadingBom(data,size);
        for (size_t i=pos;i<size;++i) {
            const uint8_t c=data[i];
            if (!utf8.validByte(c)) return {PreviewCode::Encoding,line};
            if (c=='\r' || (c=='\n' && (!i || data[i-1]!='\r'))) ++line;
        }
        if (!utf8.complete()) return {PreviewCode::Encoding,line};
        return {PreviewCode::Valid};
    }

    int nextByte() override {
        return pos<size ? data[pos++] : -1;
    }
    bool complete() const { return pos==size; }
};

}}  // namespace iotm_rpc::scenario
#endif
