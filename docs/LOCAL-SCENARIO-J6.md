# J6 — authenticated local preview

Only the synchronous ESP8266 J4 profile includes this adapter. J4 remains
off by default. A ready coordinator, enabled web credentials and successful
authentication on the requesting socket are required for discovery.
During its existing /config response the device sends the text marker
`/scncap|1` before the first binary frame. The original binary files and
their order are unchanged.

## Request and reply

One complete WebSocket text message carries the command, a 16-digit
lowercase hex request ID, three 64-digit lowercase SHA-256 hex digests
(config.json, original scenario.txt, proposed scenario), then the exact
draft. A single ASCII pipe separates fields. Bytes after the fifth pipe
are opaque UTF-8 script data, including any pipes, BOM and line endings.
The draft must contain 1 to 8192 bytes. No filename, transport fragments,
credentials or arbitrary controller commands are accepted by this parser.

```text
/scncheck|id|configDigest|sourceDigest|draftDigest|draft
/scncheck|id|code|line
```

Recheck credentials and socket authentication on every request. Reply
only to the requesting client. Malformed envelopes are dropped. The
standard authentication challenge remains available. The fixed response
buffer contains the request ID, an allowlisted diagnostic and a one-based
line (zero if unavailable). The ID correlates results, it grants no rights.
J5 validates the revision and bytes. No file is created and no script runs.

## Client and limits

Client.34 requires Web Crypto, the same authenticated LAN socket and
the exact original read from that socket. Only a user request in the
editor sends the draft. The existing local WebSocket is unencrypted.
Use a trusted LAN. No MQTT, cloud or legacy write fallback. Old firmware
retains local editing and comparison without showing the preview action.

Run the local_scenario_activation host suite for framing, authorization,
truncation, digest mismatch, revision conflict, private diagnostics and
zero flash mutation. Client unit and synthetic Chrome checks cover the
other end. Check real peak heap, WebSocket frame limits, watchdog and
authentication behavior before deploying this experimental profile.
