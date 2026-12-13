# MQTT 0.11 / Web Lab 0.8

Both updated packages are required for chunks and multiple routes. Keep local MQTT credentials and `state` untouched. Restart the Web Lab and bridge, not the broker (same topic ACL). Start a second virtual device with a distinct state directory and ID:

```sh
./start.sh --port 8766 --state "$PWD/state-lab2" --device-id LAB002
```

Restart the bridge with `./start-mqtt.sh --target lab2=8766`. Multiple `--target NAME=PORT` options are accepted; default route points to `--lab-port` (8765). All ports are loopback only; aliases are an explicit server-side allowlist, not arbitrary user-supplied hosts. `--device-id` initializes a new state's identity and refuses an existing state with a different ID. Never run two servers on the same state directory. In the browser Connection tab use `default` or `lab2` and the same broker credentials. Available routes are returned on a successful connection; they are configured aliases, not live discovery. Each new connection is scoped to one controller. Distinct users of the same MQTT account are not isolated from one another. Do not expose the broker publicly.

## Wire extension

Existing topics `iotm-lab/v1/request/<UUID>` and `response/<UUID>`, QoS 1, non-retained. New open data: `{target:"lab2",chunk:1}`; ready data: `{target:"lab2",targets:["default","lab2"],chunk:1}`. Legacy default-only sessions remain compatible. A non-default route cannot silently fall back on a legacy bridge. Sequence numbers count physical envelopes. Small logical messages use the legacy `kind,data` envelope. Larger messages are serialized as UTF-8 JSON `{kind,data}`, split into 16 KiB blocks, base64 encoded, with kind `chunk`, data `{id,index,total,size,hash,part}`. `hash` is lowercase SHA-256 of the complete logical message bytes. Each block is about 22 KiB on the MQTT wire plus JSON metadata. Same ID/hash/size/total and exact consecutive indices required. QoS duplicate envelopes are ignored by session sequence; gaps or invalid chunks close the session. Complete logical payload is verified before dispatch. Each direction has one active assembly per session, max logical JSON size 3 MiB; downstream command limit 2 MiB (including command header and serialized transaction). Binary WS replies are base64 inside logical JSON, so logical size differs from file size. Browser waits for MQTT PUBACK before sending the next block; this acknowledges broker delivery, not durable device storage. No compression, disk staging, cross-session resume or per-block application acknowledgement. Partial assemblies discarded when session closes. Reconnect then re-read; query transaction UUID if commit outcome uncertain. No blind mutation replay. SHA-256 is integrity verification, not authentication. No ESP32 firmware changes, no guarantee that this RAM-based algorithm fits ESP32.

## Validation

50 JS tests, 24 Python tests passed. New cases cover large Unicode, SHA corruption, missing fragments, duplicate QoS sequence, legacy route refusal, both browser directions, real aiohttp WS calls to two isolated devices, large transaction and response. Mosquitto/Paho/MQTT.js broker delivery and Svelte build not run in authoring environment (dependencies absent). Test using local Ubuntu. Keep test credentials; configuration/scenario may themselves contain secrets even though settings passwords are filtered.
