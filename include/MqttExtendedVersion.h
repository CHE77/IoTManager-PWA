#pragma once

// Project release version, independent of upstream IoTManager FIRMWARE_VERSION.
#define MQTT_EXTENDED_VERSION "0.15.2-beta.1-pre.9+testing.1"

#ifdef IOTM_GIT_BUILD_METADATA
#include "IotmGitBuild.h"
#else
#define IOTM_GIT_REVISION "unknown"
#endif
