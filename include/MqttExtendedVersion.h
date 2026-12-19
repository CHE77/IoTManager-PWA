#pragma once

// Project release version, independent of upstream IoTManager FIRMWARE_VERSION.
#if defined(IOTM_RPC_LOCAL_SETTINGS_RECOVERY) && IOTM_RPC_LOCAL_SETTINGS_RECOVERY == 1
#define MQTT_EXTENDED_VERSION "0.15.2-beta.1-pre.11"
#else
#define MQTT_EXTENDED_VERSION "0.15.2-beta.1-pre.10"
#endif

#ifdef IOTM_GIT_BUILD_METADATA
#include "IotmGitBuild.h"
#else
#define IOTM_GIT_REVISION "unknown"
#endif
