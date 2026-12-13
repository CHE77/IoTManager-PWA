# Web Lab transaction protocol v1 (experimental)

WebSocket text commands `command|JSON`, reply binary `txresp|0012|JSON`. Errors retain `/laberror|...`. UUIDs generated on the client. This protocol is implemented only by Web Lab 0.6; no ESP firmware or MQTT implementation is shipped.

| Command | Request | Response |
|---|---|---|
| /txinfo | empty | revision, undo (latest rollbackable transaction ID or null) |
| /txprepare | id, baseline (config, scenario, items, widgets, identity), expectedLayout, config, layout, scenario | id, state: prepared, revision |
| /txcommit | id | id, state: committed, revision, digest, rollback |
| /txstatus | id | committed receipt or state: unknown |
| /txabort | id | aborted or existing receipt |
| /txundo | id, undo, revision | new committed receipt |

Preparation is in memory and connection-scoped, expires after 60 seconds. Commit requires unchanged revision. Server computes layout and compares supplied layout; malformed content and duplicate IDs rejected. Receipt digest covers prepared request (or undo request), not a digital signature. Snapshot is authoritative; the three exports are derived. Last 64 receipts are retained. Undo covers config/layout/scenario only. HTTP reads expose committed snapshot. Legacy WS writes remain for comparison with original UI; their compatibility does not add transaction capabilities to physical ESP.

## ESP32 / MQTT next design (not implemented)

- Add authenticated, versioned capability discovery and a shared transaction engine invoked from local WS and remote MQTT; legacy devices remain read-only in this client.
- Transfer manifests and bounded chunks, with exact byte lengths and SHA-256 for each file. Avoid sending credentials or full settings over MQTT. Authorize per-device configuration topics, use TLS and non-retained commands, correlate replies with request IDs. Cap staged sizes based on actual LittleFS space and RAM. Validate module catalog, IDs, layout and scenario before activating.
- Store two configuration generations plus a durable commit marker or journal; boot must select a fully verified generation, not independently updated filenames. Account for power loss during writes, rename, activation and rollback. Do not equate Linux atomic rename with power-loss safety on ESP32.
- Bind prepare to base revision and identity; atomically verify expected revision at commit. Persist bounded idempotency receipts with committed generation; status query after reconnect; no automatic replay of uncertain commits. Validate onStart behavior and physical actuator safety before enabling real writes. Test on spare device and simulate disconnect/reboot/full flash before deployment.
