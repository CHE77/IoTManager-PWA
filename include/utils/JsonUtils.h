#pragma once

#include "Global.h"
#include <ArduinoJson.h>

// Аллокатор для выделения памяти ArduinoJson в PSRAM
// При недостатке PSRAM (или её отсутствии) переключается на стандартный DRAM-хип
#if defined(ESP32)
struct SpiRamAllocator {
  void* allocate(size_t size) {
    if (psramFound()) {
      return heap_caps_malloc(size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    }
    return malloc(size);
  }
  void deallocate(void* pointer) {
    if (!pointer) {
      return;
    }
    if (psramFound()) {
      heap_caps_free(pointer);
    } else {
      free(pointer);
    }
  }
  void* reallocate(void* ptr, size_t new_size) {
    if (psramFound()) {
      return heap_caps_realloc(ptr, new_size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    }
    return realloc(ptr, new_size);
  }
};
#else
struct StandardAllocator {
  void* allocate(size_t size) { return malloc(size); }
  void deallocate(void* pointer) { free(pointer); }
  void* reallocate(void* ptr, size_t new_size) { return realloc(ptr, new_size); }
};
#endif

#if defined(ESP32)
using SpiJsonDocument = BasicJsonDocument<SpiRamAllocator>;
#else
using SpiJsonDocument = BasicJsonDocument<StandardAllocator>;
#endif

extern String jsonReadStrDoc(SpiJsonDocument& doc, String name);
extern void jsonWriteStrDoc(SpiJsonDocument& doc, String name, String value);

extern String jsonWriteStr(String& json, String name, String value, bool e = true);
extern String jsonWriteInt(String& json, String name, int value, bool e = true);
extern String jsonWriteFloat(String& json, String name, float value, bool e = true);
extern String jsonWriteBool(String& json, String name, boolean value, bool e = true);

extern bool jsonRead(const String& json, String key, long& value, bool e = true);
extern bool jsonRead(const String& json, String key, float& value, bool e = true);
extern bool jsonRead(const String& json, String key, String& value, bool e = true);
extern bool jsonRead(const String& json, String key, bool& value, bool e = true);
extern bool jsonRead(const String& json, String key, int& value, bool e = true);
extern bool jsonReadArray(const String& json, String key, std::vector<String>& jArray, bool e = true);

extern String jsonReadStr(const String& json, String name, bool e = true);
extern int jsonReadInt(const String& json, String name, bool e = true);
long int jsonReadLInt(const String& json, String name, bool e=true);
extern boolean jsonReadBool(const String& json, String name, bool e = true);

extern bool jsonWriteStr_(String& json, const String& name, const String& value, bool e = true);
extern bool jsonWriteBool_(String& json, const String& name, bool value, bool e = true);
extern bool jsonWriteInt_(String& json, const String& name, int value, bool e = true);
extern bool jsonWriteFloat_(String& json, const String& name, float value, bool e = true);
void writeUint8tValueToJsonString(uint8_t* payload, size_t length, size_t headerLenth, String& json);
extern bool jsonMergeObjects(String& json1, String& json2, bool e = true);
extern void jsonMergeDocs(JsonObject dest, JsonObjectConst src);
extern void jsonErrorDetected();
