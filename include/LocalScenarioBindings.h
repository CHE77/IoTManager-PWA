#pragma once
#include "classes/IoTScenario.h"

#if IOTM_LOCAL_SCENARIO_J2
#include <ESPConfiguration.h>
#include <stdlib.h>
#include <new>
#include <string.h>

namespace iotm_rpc { namespace scenario {

enum class BindingError : uint8_t {
    None, Missing, Ambiguous, Remote, Reserved, UnknownCommand, Arity,
    Argument, Assignment, Changed, Memory
};

// No source text, argument values or configuration data in diagnostics.
struct BindingIssue {
    BindingError error=BindingError::None;
    int line=0;
};

inline bool eventHash(uint32_t hash) {
    return hash==hashLit("onInit") || hash==hashLit("onStart") || hash==hashLit("onWifi");
}

// A short-lived index for one parse. Never call exec(), getValue() or a
// module command to infer the type of an expression.
class Bindings {
    struct Entry {
        String id, subtype;
        IoTItem* item;
        uint32_t hash;
        int line;
        Entry* next;
    };
    Entry* first=nullptr;
    BindingIssue* issue;

    static bool event(const String& name) {
        return name=="onInit" || name=="onStart" || name=="onWifi";
    }

    // The dispatcher resolves by hash, so a same-hash alias must also veto
    // approval. Startup events may have a temporary item or no item yet.
    static BindingError resolve(const String& name,uint32_t hash,IoTItem*& result) {
        result=nullptr;
        if (!name.length() || hash==FNV1A_EMPTY_HASH || hashFNV1a(name)!=hash)
            return BindingError::Missing;
        const bool system=event(name);
        if (eventHash(hash) && !system) return BindingError::Reserved;
        for (auto* item:IoTItems) {
            if (!item || item->getIDHash()!=hash) continue;
            if (result || item->getID()!=name) return BindingError::Ambiguous;
            if (system && item->iAmLocal) return BindingError::Reserved;
            result=item;
        }
        if (system) return BindingError::None;
        if (!result) return BindingError::Missing;
        return result->iAmLocal ? BindingError::None : BindingError::Remote;
    }

    Entry* bind(const String& name,uint32_t hash,int line) {
        for (Entry* e=first;e;e=e->next) {
            if (e->hash!=hash) continue;
            if (e->id==name) return e;
            fail(BindingError::Ambiguous,line);
            return nullptr;
        }
        IoTItem* item;
        const BindingError reason=resolve(name,hash,item);
        if (reason!=BindingError::None) {
            fail(reason,line);
            return nullptr;
        }
        Entry* entry=new (std::nothrow) Entry{name,item?item->getSubtype():String(),item,hash,line,first};
        if (!entry || entry->id!=name || (!event(name) && !entry->subtype.length())) {
            delete entry;
            fail(BindingError::Memory,line);
            return nullptr;
        }
        first=entry;
        return entry;
    }

    static bool integer(const ExprAST* arg,double low,double high) {
        const auto* value=arg->literal();
        if (!value || !value->isDecimal || !value->valS.length()) return false;
        // Match the float the device will pass, including conversion to
        // signed long/int. Never rely on a rounded out-of-range literal.
        const char* text=value->valS.c_str();
        // Check the original fractional digits before strtod rounds them away.
        if (const char* dot=strchr(text,'.')) {
            for (const char* p=dot+1;*p;++p) if (*p!='0') return false;
        }
        const double n=strtod(text,nullptr);
        return n>=low && n<=high && n==value->valD;
    }

    static bool query(const String& name) {
        return name=="getHours" || name=="getMinutes" || name=="getSeconds" ||
               name=="getMonth" || name=="getMonthText" || name=="getDay" ||
               name=="getWeekday" || name=="getWeekdayText" || name=="gethhmm" ||
               name=="gethhmmss" || name=="getTime" || name=="getRSSI" ||
               name=="getIP" || name=="getUptime" || name=="mqttIsConnect" ||
               name=="wifiIsConnect";
    }

public:
    explicit Bindings(BindingIssue* out):issue(out) {}
    Bindings(const Bindings&)=delete;
    Bindings& operator=(const Bindings&)=delete;
    ~Bindings() {
        while (first) {
            Entry* e=first;
            first=e->next;
            delete e;
        }
    }
    bool fail(BindingError reason,int line) {
        if (issue && issue->error==BindingError::None) {
            issue->error=reason;
            issue->line=line;
        }
        return false;
    }
    bool reference(const String& name,uint32_t hash,int line) {
        return bind(name,hash,line)!=nullptr;
    }
    bool call(const String& name,uint32_t hash,const String& cmd,
              const std::vector<ExprAST*>& args,int line) {
        const size_t n=args.size();
        if (!cmd.length()) {
            if (hashFNV1a(name)!=hash || !query(name))
                return fail(BindingError::UnknownCommand,line);
            return !n || fail(BindingError::Arity,line);
        }
        if (event(name) || name=="exit" || cmd=="exit")
            return fail(BindingError::Reserved,line);
        const Entry* entry=bind(name,hash,line);
        if (!entry) return false;
        const String& type=entry->subtype;
        if (cmd=="getIntFromNet" || cmd=="doByInterval" ||
            (type=="Timer" && (cmd=="stop" || cmd=="reset" || cmd=="continue")) ||
            (type=="ButtonOut" && cmd=="change") || (type=="Buzzer" && cmd=="notone"))
            return !n || fail(BindingError::Arity,line);
        if (cmd=="setInterval" || (type=="Timer" && cmd=="int")) {
            if (n!=1) return fail(BindingError::Arity,line);
            // Positive intervals are multiplied by 1000, negative ones negated.
            return integer(args[0],-2147483647,2147483) || fail(BindingError::Argument,line);
        }
        if ((type=="ButtonOut" && cmd=="pulse") || (type=="Timer" && cmd=="setInitCountDown")) {
            if (n!=1) return fail(BindingError::Arity,line);
            return integer(args[0],cmd=="pulse"?1:0,2147483647) || fail(BindingError::Argument,line);
        }
        if (type=="Buzzer" && (cmd=="tone" || cmd=="tones")) {
            if (cmd=="tone" ? n!=2 : (!n || n%2)) return fail(BindingError::Arity,line);
            for (size_t i=0;i<n;++i) {
                const bool positive=cmd=="tone" ? i==0 : i%2!=0;
                if (!integer(args[i],positive?1:0,2147483647))
                    return fail(BindingError::Argument,line);
            }
            return true;
        }
        return fail(BindingError::UnknownCommand,line);
    }
    bool current() {
        for (Entry* e=first;e;e=e->next) {
            IoTItem* now;
            if (resolve(e->id,e->hash,now)!=BindingError::None ||
                now!=e->item || (now && now->getSubtype()!=e->subtype))
                return fail(BindingError::Changed,e->line);
        }
        return true;
    }
};

}}  // namespace iotm_rpc::scenario
#endif
