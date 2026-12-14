# MQTT Extended — stage 0.15.0
Firmware baseline: 334be3ff8ebe2d628c5041573278bee48cedc10a (feature/pwa-development). Client checkpoint: Svelte Reconstruction v0.14.7. This stage adds device metadata only. No RPC request subscription, file operations, heartbeat or remote rename is enabled.

## Wire format
Topic: <prefix>/<chipId>/info, e.g. /IoTmanager/10995488-1458208/info.
Retained JSON, QoS 0 (PubSubClient publication). Published on successful connect and existing HELLO requests. Example:
```json
{"id":"10995488-1458208","name":"ESP8266-test","platform":"ESP8266","firmware":500,"build":"esp8266_4mb","protocol":1,"capabilities":["info"]}
```
Only the name field is read from settings using ArduinoJson filtering. No full settings, Wi-Fi credentials, MQTT credentials or keys are published. Maximum name 96 UTF-8 bytes, ID 48 bytes, serialized metadata less than 384 bytes. On parse or serialization failure no metadata is published. Retained metadata is not liveness evidence; Classic state and HELLO semantics remain. Local rename becomes visible on next HELLO or reconnect. No claim of immediate local rename publication.
 
## Next stages (not implemented)
- Non-retained lightweight heartbeat with boot/session identity and sequence, uptime, LWT compatibility. Avoid full HELLO for Extended-capable devices.
- Remote rename with explicit local opt-in, separate management ACL, authenticated request/response and revision check; persist only settings.name, verify durable readback, publish updated info; keep chipId and prefix unchanged. Assess HOMEd name-derived topics before allowing rename.
- RPC namespace <prefix>/<chipId>/rpc/; reconcile earlier AES-256-GCM design (unique nonces, provisioned per-device keys, replay protection) before exposing private files or any write capability. Broker ACL and TLS/WSS are required outside isolated LAN. Never retain commands.
- Allowlisted items.json, widgets.json, config.json, layout.json, scenario.txt; 256-byte initial chunks; manifest with length/hash/revision. Transactional writes via staging .new/.bak, journal, validation, commit/rollback and power-loss recovery. No arbitrary file access, OTA, secrets or network/GPIO changes by this API.
- Preserve Classic topics and browser's local alias as legacy fallback; firmware name takes priority once info is received.

## Acceptance checks (not yet run)
Build esp8266_4mb and esp32_4mb3f against this baseline; inspect flash/RAM deltas. Flash firmware only on test hardware after backup, do not overwrite LittleFS. Verify retained info for each device, UTF-8 names and JSON escaping, no secrets, correct ID, fresh info on HELLO after local rename. Confirm original widgets, status, controls, graphs and local WS still work. Test missing/oversized name and disconnected broker; verify no false online from retained info. No firmware or hardware test claimed by this commit.

## Stage 0.15.1 — heartbeat
Metadata hardware confirmation: ESP8266 esp8266_4mb and ESP32 esp32_4mb. On successful MQTT connection and every 15 seconds publish non-retained QoS 0 JSON to <prefix>/<chipId>/heartbeat, e.g. {"session":123,"seq":1,"uptime":42,"heap":28416}. Session is a best-effort non-cryptographic discriminator per connection; seq resets on connection, uptime is millis()/1000 (wraps), heap omitted for other targets. No flash writes. Client should reject retained heartbeat, mark suspect at 35s and stale at 50s, and require fresh widget values after session change/offline. Only stop periodic global HELLO when all known devices in scope have demonstrated live heartbeat; manual HELLO and initial discovery remain. Metadata capability includes heartbeat. Browser ACL needs read /info and /heartbeat. No new firmware subscriptions or write permissions. Existing HOMEd LWT behavior unchanged. Build and hardware tests pending.

## Firmware build identification
Upstream numeric FIRMWARE_VERSION remains 500 (do not repurpose the updater version). The release string MQTT_EXTENDED_VERSION is maintained in include/MqttExtendedVersion.h and must be updated for each new feature release. PlatformIO pre:tools/firmware_metadata.py generates IotmGitBuild.h in the environment's build directory with the current Git revision; a non-clean tree is marked -dirty, and non-Git builds report unknown. This is build provenance, not cryptographic attestation. Startup serial prints MQTT EXTENDED and GIT REVISION. Retained /info additionally includes extendedVersion and gitRevision; metadata serialization limit is now 512 bytes. Existing clients may ignore the additional fields. No settings or filesystem changes on the controller. Local stock web UI remains unchanged. ESP builds and verification of metadata at runtime pending.
