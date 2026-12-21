# J4 — guarded scenario boot and writer coordination

Experimental, off by default. No profile enables this mode. No new WS or
MQTT writer, PWA release or device test. Never enable this mode for a
working automation without checking its script against the J2/J3 subset.

## Boot and execution

- IOTM_LOCAL_SCENARIO_J4=1 requires the ESP8266 4 MB synchronous E2
  LittleFS profile and IOTM_LOCAL_SCENARIO_J2=1 in all translation units.
  Enrollment, storage fixtures and settings self-test are excluded.
- After successful E2 startup, use the already mounted LittleFS instance.
  The single coordinator inspects J1 once before module creation. An
  interrupted pre-commit stage may be discarded according to J1 rules.
  Ambiguous artifacts block activation. There is no automatic rollback.
- After configure and before onInit, parse only the installed scenario
  into a detached engine. Check its exact bytes including BOM, J2 limits
  (8192 bytes), J3 bindings, absence of stages and both live digests again.
  Only a complete parse can install the dispatch index. A blocked start
  leaves scenarios inactive and normal controller startup continues.
  The default build still uses the original scenario loader.
- A single synchronous owner admits save and restore only after successful
  startup. Reentrant calls cannot access the transaction or its revision.
  Unknown leaves the running tree unchanged and requires a new boot.
  A lost acknowledgement can therefore be followed by a different
  installed script at the next boot. No code exposes these methods to a
  transport. The caller still needs authority, resources and approval.

## Writer boundary

J4 disables the legacy config/layout/scenario WS save group, including its
reload and onStart side effects, the panic reset writer and HTTP image
upload. E2 already disables generic HTTP mutations and legacy upgrade
restore. File utilities and the selected direct module writers check the
reserved root names and reject dot components. The standard HTTP file
reader also withholds .scn- artifacts after a profile change.

This is cooperative exclusion for the reviewed paths, not a filesystem
lock. Review new modules, direct FS calls and other profiles separately.
No cross-core coordination or ESP32 storage adapter is provided. Matching
config bytes and referenced live modules does not establish that every
unreferenced config entry was loaded. Resource peaks, watchdog behavior
and real power loss still require separate verification.

## Checks

Run `/usr/bin/python3 tools/run_rpc_host_tests.py --case local_scenario_mode`
and `/usr/bin/python3 tools/run_rpc_host_tests.py --case local_scenario_activation`.
Tests cover default and opt-in policy, unsupported flags, malformed live
files, changed revisions during startup, nested requests, lost acknowledgement
and event dispatch after 158 save and 6 restore interruption snapshots.

Standalone ESP8266 objects checked with J4 off and on include Main,
IoTScenario, EspFileSystem, FileUtils, WS, HTTP, Runtime, LogTxt and
Telegram_v2. The separate SDcard driver uses SPI and SdFat APIs incompatible
with the pinned ESP8266 core in both the baseline and this revision.
Its import function was checked separately with synthetic I/O in both
modes. No complete firmware link, upload or hardware run.
