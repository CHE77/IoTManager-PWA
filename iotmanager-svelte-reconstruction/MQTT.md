> Version 0.11 / 0.8 update: see MQTT-CHUNKS.md for negotiated chunking and multi-controller routing. The remainder describes the original v1 baseline.
# MQTT lab 0.7 / UI 0.9

This is a loopback-only test, not a deployed IoTManager MQTT protocol. No ESP32 firmware is changed. Use synthetic configurations: `config.json` and scenarios may contain secrets. The broker can read every message. Two distinct password-protected accounts share a single trusted test namespace; they do not provide isolation between users of the `ui` account.

## Ubuntu

Install `mosquitto` and `mosquitto-clients` (Mosquitto must be built with WebSockets support). Leave Web Lab on port 8765. In separate terminals in the Web Lab directory:

```
./start.sh
./start-broker.sh
./start-mqtt.sh
```

The broker prompts to create passwords for `bridge` and `ui` on first run. The bridge prompts for the `bridge` password. Both listeners bind to loopback: MQTT 18884, WebSockets 9001. No public listener or TLS certificate setup is included. The bridge always connects to local Web Lab, not an ESP32.

In the reconstructed Svelte project run `npm install`, `npm test`, `npm run build`, `npm run dev`. Open http://127.0.0.1:5174/?mode=mqtt#/ and enter `ws://127.0.0.1:9001/mqtt`, `ui`, and its password. Browser credentials are kept in page memory only. A remote ws:// endpoint is rejected; external WSS deployment needs separate TLS, ACL and routing design.

Check toggle, configurator save, UUID and revision in diagnostics, rollback, and comparison on 8765. To test disconnection, stop the bridge, then restart it; use Retry or reload, and query the transaction ID if a commit was uncertain. Do not repeat a commit with a new UUID without checking state.

## Envelope

`iotm-lab/v1/request/<session UUID>` and `iotm-lab/v1/response/<session UUID>`; MQTT 3.1.1 QoS 1, no retained commands or results, clean sessions. Each direction uses an increasing `seq` starting at 0. Request kinds: open, command (legacy WS string), close. Responses: ready, text, binary (base64 original binary WS packet), closed. Sequence duplicates discarded; gaps close session; each session has an independent downstream WS and expires after 18 seconds without requests. Client sends ping every 2 s through existing transport. Session ID is not a credential. Up to 8 sessions. Message envelope capped at 3 MiB; original Web Lab websocket caps at 2 MiB. No chunking yet. Passwords in `settings.json` are not sent: only id and mqttPrefix are forwarded from `settin`. Configuration and scenario contents are NOT sanitized. No system settings, file API, OTA, or arbitrary module order over MQTT. The bridge filters commands. Durable receipts remain in the authoritative Web Lab snapshot. Disconnect/restart discards prepared transactions; committed receipts can be queried with a new session.

## Test status

`python -m unittest discover -q`: 20 passed in local environment. New tests drive bridge handlers with simulated MQTT delivery and real aiohttp WebSockets. JS adapter tests inject a fake MQTT client. Mosquitto, Paho MQTT, actual MQTT.js and browser build not tested in authoring environment; test on Ubuntu. Public Internet deployment and physical ESP32 not verified.
