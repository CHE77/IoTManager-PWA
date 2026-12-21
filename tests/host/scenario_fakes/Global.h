#pragma once
// Synthetic Arduino surface. Calls with external side effects count as failures.
#include <cassert>
#include <cctype>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>
#include <functional>
#define F(s) (s)
#define INPUT 0
#define OUTPUT 1

struct String : std::string {
    using std::string::string;
    String() = default;
    String(const std::string& s):std::string(s) {}
    explicit String(char c):std::string(1,c) {}
    explicit String(size_t n):std::string(std::to_string(n)) {}
    explicit String(int n):std::string(std::to_string(n)) {}
    explicit String(float n):std::string(std::to_string(n)) {}
    void replace(const String& a,const String& b) {
        if (a.empty()) return;
        auto p=find(a);
        if (p!=npos) std::string::replace(p,a.length(),b);
    }
};
struct {
    template<class... Args> void printf(Args...) {}
    void println(int) {}
} Serial;
template<class... Args> void SerialPrint(Args...) {}
static std::function<void()> onYield;
inline void yield() { if (onYield) onYield(); }
namespace fs {
struct File {
    bool opened=false;
    size_t pos=0;
    std::string data;
    explicit operator bool() const { return opened; }
    bool available() { return pos<data.size(); }
    int read() { return available()?static_cast<unsigned char>(data[pos++]):-1; }
    void close() { opened=false; }
};
}
struct {
    std::string script;
    fs::File open(const char*,const char*) {
        fs::File f;
        f.opened=true;
        f.data=script;
        return f;
    }
} FileFS;
static bool _time_isTrust=false;
static struct { int hour,minute,second,month,day_of_month,day_of_week; } _time_local{};
inline String getTimeLocal_hhmm(){return "";}
inline String getTimeLocal_hhmmss(){return "";}
inline String getDateTimeDotFormated(){return "";}
inline String getTimeLocal_Month(bool){return "";}
inline String getTimeLocal_Weekday(bool){return "";}
static String settingsFlashJson,errorsHeapJson;
inline String jsonReadStr(const String&,const String&){return "";}
inline bool mqttIsConnect(){return false;}
inline bool isNetworkActive(){return false;}
inline void addPortMap(String,String,float,String,float){assert(false);}
struct {
    void restart(){assert(false);}
    int getFreeHeap(){return 24000;}
} ESP;
struct {
    void pinMode(int,int){assert(false);}
    int digitalRead(int){assert(false);return 0;}
    int analogRead(int){assert(false);return 0;}
    void digitalWrite(int,int){assert(false);}
    void digitalInvert(int){assert(false);}
} IoTgpio;
struct { int RSSI(){return 0;} } WiFi;
struct { bool publish(const char*,const char*,bool){assert(false);return false;} } mqtt;
