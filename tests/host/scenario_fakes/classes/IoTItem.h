#pragma once
#include "Global.h"

constexpr uint32_t FNV1A_EMPTY_HASH=2166136261U;
constexpr uint32_t hashLit(const char* str,uint32_t hash=FNV1A_EMPTY_HASH){
    return *str?hashLit(str+1,(hash^uint8_t(*str))*16777619U):hash;
}
inline uint32_t hashFNV1a(const String& s){return hashLit(s.c_str());}
struct IoTValue {
    float valD=0;
    String valS;
    bool isDecimal=true;
};
struct IoTItem {
    String id,subtype;
    bool iAmLocal=true;
    uint32_t hash;
    IoTItem(const String& name,const String& type):id(name),subtype(type),hash(hashFNV1a(name)) {}
    String getID() const {return id;}
    uint32_t getIDHash() const {return hash;}
    String getSubtype() const {return subtype;}
    IoTValue value;
    unsigned writes=0;
    void setValue(const IoTValue& v,bool){value=v;++writes;}
    void getRoundValue(){}
    int getIntFromNet(){return 0;}
    void doByInterval(){assert(false);}
    void setInterval(int){assert(false);}
    int getInterval(){return 0;}
    IoTValue execute(const String&,std::vector<IoTValue>&){assert(false);return {};}
};
static IoTItem trigger("a","Variable"),output("b","Variable");
inline IoTItem* findIoTItem(uint32_t id){
    if(id==hashLit("a"))return &trigger;
    if(id==hashLit("b"))return &output;
    return nullptr;
}
