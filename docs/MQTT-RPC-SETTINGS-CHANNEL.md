# G5 authenticated records for settingsSafe

RpcSettingsChannel.h wraps the [G4 inner messages](MQTT-RPC-SETTINGS-SAFE.md).
RpcSettingsAead.h uses BearSSL on ESP8266 and Mbed TLS on ESP32. The client
uses Web Crypto. No runtime subscription, publisher, session establishment,
enrollment or local opt-in switch is enabled. Keep rpc-disabled.

## I5 configuration index in the loopback lab

The owner chooses **Сводка конфигурации** and then **Разрешить сводку**.
In the reader tab choose **Получить сводку**. An index session grants only
the five document sizes and the generation. Approval, HTTP relay, subscription
and device session all use the selected scope for the entire lease. Revocation,
owner logout or expiry clears the view. No settings, rename or file operations
are available in this mode.

Use the G10/G11 commands below with matching checkouts. The default session
still reads settingsSafe. Run `--check-pwa` for the browser check including
the five sizes, refresh and revoke. Only the synthetic host provides
`ReadAuthority::measureConfig`. The default implementation fails closed.
Production firmware keeps remote RPC disabled.

| Field | Contract |
| --- | --- |
| Route after the bound principal | `/configIndex/get` and `/configIndex/reply` |
| Inner request | Version 1, operation 2, four-byte big-endian sequence |
| Inner response | Version 1, operation 0x82, same sequence, 32-byte SHA-256 of the public JSON, then JSON |
| Maximum size | 128 JSON bytes, 166 inner bytes, 186 encrypted bytes before MQTT framing |
| Canonical JSON key order | generation, items, widgets, config, layout, scenario |

All fields are unsigned integers. The generation is a nonzero uint32.
The remaining fields count UTF-8 bytes of the corresponding documents.
Array documents require at least two bytes. An empty scenario is valid.
The lab limits are 512 KiB per document and 2 MiB in total. These are
protocol limits, independent of actual flash space or heap capacity.
No filenames, document contents or private-file digests are accepted.

A future device provider must measure one coherent generation or fail.
It must advance generation even on same-length edits. The projection digest
only identifies the public metadata. It cannot verify file contents or
authorize a later write. The lab uses one immutable synthetic generation.

## I6 module and widget catalogs

In the G10/G11 loopback lab, choose **Каталоги модулей и виджетов** and
**Разрешить каталоги** on the owner page. Select **Получить каталоги** on
the reader page. The reader can filter the two lists locally. Refresh
discards the old lists before requesting a new generation.

The catalog grant is exclusive and uses only `/catalog/get` and
`/catalog/reply` under the bound principal. A settingsSafe or configIndex
lease grants no catalog access. The device provider defaults to unavailable.
The lab's synthetic catalog shares generation 3 with I5 and I7.
No physical subscription, file reader or remote writer is enabled.

| Inner request field | Bytes | Meaning |
| --- | ---: | --- |
| Version and operation | 2 | 1 and 3 |
| Sequence | 4 | Same G5 counter, fresh for every page |
| Generation | 4 | Zero for discovery, then the nonzero generation returned by page zero |
| Page | 2 | Zero for counts, then one-based entries in order |

All integers use big-endian encoding. The encrypted request is 32 bytes.
The reply carries operation 0x83 and the usual 38-byte inner header with
the sequence and SHA-256 of this page's canonical JSON. Each encrypted
response is at most 281 bytes. JSON fields in order are generation, page,
items, widgets and, for nonzero pages only, entry. Counts are bounded to
128 each. Module entries contain id, subtype, type. Widget entries follow
and contain name, widget. Only ASCII letters, digits, underscores and
hyphens are allowed in these fields, up to 40 bytes or 16 for type.
There are no instance parameters, file paths or scripts.

The provider must return a coherent row with matching counts and advance
generation on any change. The browser checks each authenticated page and
its digest, rejects duplicate template identities, then reads page zero
again and compares its revision before publishing both lists together.
No partial results survive a failed read. A new attempt starts at zero.
The 60-second lease still applies to the whole transfer.

## I7 configured items and dashboard bindings

Choose **Элементы и виджеты** and **Разрешить привязки** on the owner page.
Choose **Получить привязки** on the reader page. Filter locally by tab or
select **Без виджета**. Changing filters sends no traffic. Refresh starts
a fresh read. The view is cleared on expiry, revoke and owner disconnect.

Bindings have their own grant, owner confirmation and exact routes
`/bindings/get` and `/bindings/reply`. The operation pair is 4 and 0x84.
I6 page framing, bounds, sequence, per-page digest and final header check
apply. An I6 catalog grant does not authorize I7. Page zero counts configured
items and layout rows, including chart date inputs. The provider must read
one generation and reject topics outside the exact local device root.

| Entry | Fields in canonical order |
| --- | --- |
| Configured item | id, subtype, widget (template name or nil) |
| Layout row | id (local topic segment), name (template), widget (renderer), tab, date |

Identifiers use the I6 alphabet and limit, with up to 45 bytes for the
layout ID to accommodate the chart suffix. An empty tab means ungrouped.
Other tab labels follow the device name rules up to 48 UTF-8 bytes.
The complete page must still fit in 223 JSON bytes. Oversized pages fail
without truncation. No values, full topics, scripts or arbitrary modifiers
are included.

The reader matches unique IDs and template names across the two lists.
A chart with date set to true also requires an inputDate/input companion
on the same tab with the ID suffix `-date`. The companion cannot collide
with a configured ID. Hidden items must have no layout row. Missing, extra,
duplicate or conflicting bindings discard the entire result.
The default provider remains unavailable. Only the synthetic loopback
device supplies these rows. No board subscription or remote writes.

## Record contract

| Field | Bytes | Meaning |
| --- | ---: | --- |
| Sequence | 4 | Unsigned big-endian G4 sequence, initially positive |
| Ciphertext | 6, 12 or 39–261 | Complete request or reply |
| Tag | 16 | AES-256-GCM authentication tag |

The request is 26 bytes for settingsSafe and configIndex, or 32 bytes for
catalog and bindings. The largest reply buffer holds 281 bytes before
MQTT framing. Never assume a 256-byte publish buffer will fit. Authenticate
the exact MQTT topic bytes as additional data with no terminator. Select
the direction key locally. Reject unknown and retained deliveries. Never
use a client field to declare a request verified.

Use the deterministic IV construction in [NIST SP 800-38D, section 8.2.1](https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf).
The trusted authority supplies the fixed eight-byte session context. Append
the four sequence bytes to form the 96-bit IV. The authenticated inner
sequence must match. Each session requires two fresh, distinct, dedicated
direction keys, one sender per key and an increasing sequence with no reuse
or wrap. G2 consumes a request before a reply may be encrypted. Failed sends
and cancellations never allow another encryption with the same invocation.

## Lifetime and integration boundary

- Only a trusted authority may establish the binding and hand off Material
  after independent authentication. Bind the device, principal, connection,
  context, direction and generation to the fresh session. The existing
  RpcSessionKeys helper requires a fresh authenticated transcript. Device
  storage keys, passwords, proof advertisements and heartbeat IDs are
  ineligible as record keys or authentication evidence.
- Keep one serialized session and workspace per active device. Pass the
  verified G3 delivery metadata, exact topic length and encrypted bytes to
  receive. On Allow, release only the encrypted reply on its bound route
  while the session is still valid. Never queue or cache either message.
- Keep Workspace off the device stack. It is wiped on every return.
  SettingsReadSession owns the installed material and clears it on close
  and destruction. Never restore a lease or key pair after boot. The final
  authorization check runs after sealing.
- This record layer requires verified TLS/WSS on both hops, clean sessions,
  per-device and per-principal ACLs, broker retained-request restrictions
  and explicit owner permission. The test authority simulates these inputs.
  Real policy enforcement, key lifecycle, memory and timing on each board
  must be verified before deployment.

## Isolated checks

Run /usr/bin/python3 tools/run_rpc_host_tests.py --case rpc_settings_channel.
The host suite uses OpenSSL, synthetic data and the actual E2/G2/G4 code.
The client suite tests/mqtt-settings-channel.test.js uses the same public
HKDF fixture and pinned encrypted records. Never use test context, keys
or counters in deployment.

## G6 loopback MQTT lab

From the firmware root, pass the path to the trusted Extended UI checkout
containing package.json. The runner executes its test script.

```sh
/usr/bin/python3 tools/run_rpc_mqtt_lab.py /path/to/iotmanager-svelte-reconstruction
```

The optional run needs the installed ESP8266 ArduinoJson and PubSubClient
sources, g++ with sanitizers, OpenSSL headers, Python cryptography, Node
with Web Crypto, the client's MQTT.js and Mosquitto with WebSocket support.
It creates a disposable directory, a temporary CA and separate identities
for broker, device, reader and observer. It starts a dedicated broker on
two ephemeral IPv4 loopback ports, requires client certificates and uses
exact topic ACLs. No configured broker, browser profile or board is used.
It stops the child broker and removes temporary material on exit.

The C++ fixture runs the installed PubSubClient 2.8 and the real
MqttDeliveryClient::respond path over pipes. Node handles TLS for the
fixture and MQTT.js uses WSS with MQTT 5 for the client. The device uses
MQTT 3.1.1. The broker disables retained messages. The client requires a
clean CONNACK with Retain Available false and an exact QoS 0 SUBACK. The
observer receives its own health message and no settings replies.

The lab checks two reads on each of 21 connections with new synthetic
session material. A pending read is cancelled during disconnect. The
maximum escaped name and UTC offset -12 produce 218 JSON bytes, 256 G4
bytes and 276 encrypted bytes. The reply topic is 160 bytes. G6 streams
the reply with beginPublish, write and endPublish. The MQTT library buffer
stays at 256 bytes. A separate in-memory test covers the 281-byte capacity
limit (446 bytes including MQTT framing) and interrupted header/body writes.
On a short write the adapter stops the connection and closes the session.
After the two reads each run exercises one of three cleanup paths,
simulated owner logout, simulated idle expiry or MQTT disconnect.

This lab simulates authority, consent and session establishment. It does
not validate production broker policy, browser certificate selection,
on-device TLS, provisioning or physical resource limits. No production
subscription or new capability is enabled.

## G8 local consent boundary

Only a trusted device-local owner adapter may call prepare and approve.
An ordinary web login, a remote role or a key proof alone cannot supply
LocalOwner. No production adapter is connected. The host fixture simulates
the owner separately on every connection.

Use one serialized SettingsReadSession for the device lifetime. Prepare
checks the current owner, transport and read grant, reserves a strictly
new authentication generation and starts the lease (1 to 60000 ms).
Show the exact controller and principal, read-only name and time zone,
and remaining time. Keep the returned prompt local and immutable. Reads
stay blocked until a deliberate local action approves that same prompt.
The owner login generation, ACL revision, role and binding must still
match. Approval cannot renew the lease. A new login or reconnect requires
a fresh session and decision. Never persist or restore approval.

The browser demo simulates the same decisions without a network path.

## G9 owner verification and session cleanup

Supply LocalOwnerAuthority separately from ReadAuthority. Resolve the
registered owner and current authenticated local login independently.
Match nonzero device, subject and credential revision. Use a fresh login
generation after every logout or reconnect. The local owner identity
is separate from the remote reader. Even an admin grant, ordinary web
login or remote login cannot authorize the owner action. A replacement
owner or credential revision invalidates pending and approved prompts.
Only the test fixture implements this provider. Production requires a
trusted local authenticator and registration source.

After approval, pass fresh authenticated Material to install exactly once.
It checks the current binding, consumes the handoff and wipes the input on
all outcomes. A duplicate cannot replace installed keys. The MQTT callback
uses only the session's own material. Keep the session alive longer than
the adapter. Call close immediately for local denial, revocation, logout
or credential change. Closing also wipes the binding, context and both
direction keys while preserving the replay high-water mark.

Service tick even without requests. MqttDeliveryClient polls it before
and after the MQTT loop. If polling is paused, call tick separately or
close first. Expiry detection is cooperative and can be delayed by a
blocking call. Request checks also run around storage access and after
sealing. Reconnect, adapter destruction and transport failures close the
session. No cleanup can recall an already delivered reply.

With the tested ESP8266 and ESP32 toolchains, the session object including
material is 232 bytes (G8 session plus separate material was 208). The
prompt is 80 bytes, transient handoff 104, workspace 436 and encrypted
reply 448. These are object sizes, excluding TLS, heap and stack overhead.

## G10/G11 interactive consent lab

Use matching Extended firmware and client checkouts with the G6 dependencies.
Run from the firmware root. The browser mode also requires the client's Vite
and Svelte development dependencies.

```sh
/usr/bin/python3 tools/run_rpc_mqtt_lab.py /path/to/iotmanager-svelte-reconstruction --check-live
/usr/bin/python3 tools/run_rpc_mqtt_lab.py /path/to/iotmanager-svelte-reconstruction --interactive
```

The first command tests the two HTTP origins, stale actions, approval,
denial, two actual reads, revocation, idle expiry and owner disconnect.
It includes a full 60-second lease. The second
prints temporary loopback URLs. Open the owner page and its reader link.
Start a session, approve on the owner page, read on the other page and
revoke. Repeat with denial or wait 60 seconds. The last owner tab closing
signals logout. Stop with Ctrl+C. The lab exits after 50 minutes or can
be restarted after 192 sessions.

Each session uses a new synthetic device process with a monotonic clock.
Service PubSubClient even when idle so its normal keepalive remains active.
The loopback target defines IOTM_MQTT_LAB_CLOCK in both translation units.
The FIFO unit tests keep their deterministic clock.
The parent sends fixed decisions on a dedicated local pipe. MQTT bytes
use separate pipes. The device confirms cleanup before the lab announces
the terminal state. The browser uses a local HTTP bridge and the actual
SettingsSafe component. MQTT.js and disposable TLS credentials stay in
the local relay. Use on a trusted workstation only.
Anyone with local access to the owner URL can act as the simulated owner.
No production firmware hooks, user profiles or real devices are involved.

G11 runs the G5 channel and G4 validation in the reader tab. The relay
reserves a connection-wide sequence and forwards only bounded binary
records on the fixed request and reply topics. The fixture ignores
rejected reads without sending any response. The browser and host use
public synthetic vectors. This lab tests interoperability and lifecycle.
It provides no production key agreement or confidentiality against local
users. The automated runner executes the same reader module in Node.
Verify actual browser Web Crypto separately on the interactive pages.

## G12 bundled checks

From the firmware root, use the trusted Extended client checkout with
dependencies already installed. No PlatformIO invocation or upload.

```sh
/usr/bin/python3 tools/run_rpc_regression.py /path/to/iotmanager-svelte-reconstruction
```

This runs five groups with three workers by default. Use --jobs 1 on
memory-constrained hosts. The host suites, PWA tests, temporary Vite build,
G6 reconnects and G11 consent/idle tests run independently. A reported
skip in the firmware or JS tests fails the group. The live lab includes
a full minute of idle time. The regression command does not perform a
board build, measure on-device memory or test real broker policy.
Add --with-pwa for the sixth group, the H5 browser test described below.

### Optional device diagnostic

For a scheduled board check, enable IOTM_RPC_SETTINGS_SELFTEST=1 only
in a reviewed esp8266_4mb or esp32_4mb build with the E2 transaction,
recovery and key proof flags already enabled. Leave enrollment and storage
fixture modes off. Do not change a device's storage mode just for this
diagnostic. The switch defaults to zero and the extra diagnostic source
compiles to an empty object when off.

After the maintenance exit and before E2 startup recovery, the diagnostic
uses a separate session with a fixed RAM input. It shares the grant,
projection, record and platform crypto code with the normal path. Vector
source is the first G6 loopback read at epoch 1, with a 96-quote name
and UTC offset -12. Compare all 276 response bytes. Also test pending
denial, replay, simulated expiry and material cleanup. The diagnostic
does not open files, load stored keys, subscribe or publish. It never
enables remote RPC or changes the normal recovery decision.

Expect G12 settings: PASS and a second G12 heap line. bytes reports the
temporary probe object size (5504 on both tested toolchains). Times are
microseconds for the check, derivation and first read. Heap and largest
block snapshots are taken before allocation, with the probe alive and
after release. These exclude TLS and do not measure peak usage, stack,
fragmentation over time or normal loop latency. SKIP_MEMORY and any
other non-PASS status need investigation. Startup continues normally.
For a combined hardware checkpoint record only the G12 lines, E2 status,
fresh heartbeat heap and uptime. Keep credentials and raw logs private.

## H2/H3 local owner rename on the host

Use the G11 live launcher with the matching Extended client. Only the
local owner page can request a name change during an active grant. The
reader remains a viewer. The decision pipe carries S (current name and
writer generation), W (conditional rename) or Q (receipt lookup) with a
one-byte length. A separate pipe returns status, generation and current
name. No new MQTT command or board API is enabled.

The launcher seeds a synthetic document inside its temporary directory.
The host locks that directory for the device process lifetime. Inside the
local settings writer lease, compare the durable generation and active
digest before editing only settings.name. A return to an earlier name
still advances the generation. Never wrap the generation. The E2 journal
commits the document, generation and last eight operation receipts as a
single unit. Publish to the host reader only after verified readback.
This envelope is private to the host lab. Board files keep their schema.

After an ambiguous commit the editor stops. Start a new device session
to run E2 recovery and look up the operation. A receipt confirms the
earlier write even if another write has since changed the current name.
Missing receipts are inconclusive. A stale generation still prevents
reapplying a command after receipt eviction. Stopping the launcher
discards all lab data.

Run tools/run_rpc_host_tests.py --case rpc_rename_lab for competing
writers, stale generations, duplicate requests, bounded history and
simulated interruptions before the decision, after the decision and
after installation. These process tests do not measure flash behavior
or device resource limits. The G11 --check-live run also verifies the
updated name through the existing reader and checks a new session.

## H5 owner edit through Classic to the production PWA

Run from the firmware root with the matching Extended client, local
dependencies, Mosquitto with WebSockets, and google-chrome or chromium.
The first command runs H5 alone. The second includes it in the batch.

```sh
/usr/bin/python3 tools/run_rpc_mqtt_lab.py /path/to/iotmanager-svelte-reconstruction --check-pwa
/usr/bin/python3 tools/run_rpc_regression.py /path/to/iotmanager-svelte-reconstruction --with-pwa
```

The two owner tabs use the local G11 action pipe and H2/H3 host journal.
After the change event, the runner reads settingsSafe again over the
existing verified reader channel. It uses only the resulting name in a
synthetic protocol 1 /info publication with the same prefix and chip ID.
The production PWA connects over WebSockets to a separate temporary
Classic broker. That broker accepts loopback clients without credentials.
Its two listener ACLs limit traffic to HELLO on the prefix and the one
/info topic, in opposite directions. Use a trusted workstation. The
settings broker still requires mTLS and disallows retained publications.

H5 checks a conflicting owner tab, restart readback, a deliberately old
retained name, fresh resolution and a service worker reload offline. It
does not exercise the board's publishDeviceInfo implementation, physical
flash, actual broker ACLs or a production write channel. The Chrome
profile, test build, brokers and host journal are temporary.
