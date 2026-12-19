# G1 — bounded settingsSafe read

Internal E2 backend only. The MQTT callback, subscriptions, proof exchange,
firmware version and rpc-disabled advertisement are unchanged. There is
no network request, HTTP route or PWA control for this read.

## Preconditions

Only the authenticated transport layer may eventually invoke SettingsReadSession.
It must supply local opt-in, verified private transport on both hops,
the exact bound device, authenticated principal and session, a validated
envelope, a document read grant, and trustworthy live delivery metadata.
Unknown delivery and retained requests are refused. No fields from an
unverified request, proof advertisement or heartbeat grant these rights.
An admin flag alone does not grant this document.

The session owns its SessionLease and requires a monotonic 64-bit clock.
Only authenticated, correctly bound live requests reach sequence consumption.
Permission, busy and storage failures after consumption still use that
sequence. The legacy context freshness flags cannot substitute for a lease.
Use the cooperative execution context of the two E2 writers.

## Public projection

Only a verified, unchanged durable live file is eligible. No arbitrary path
or field list is accepted. Recheck the E2 digest and reject pending work,
unknown write outcomes, failed reads or unresolved startup. Borrow the
writer gate without writing. No RAM settings, sidecar contents or raw file
digest enter the output.

- name uses the existing device name validator, up to 96 UTF-8 bytes.
- timezone is optional, an integer UTC offset from -12 through +14.
  Do not coerce strings, floats or booleans.
- The output is a newly constructed JSON object in a 224-byte buffer.
  length counts serialized bytes without the terminator. revision is the
  32-byte SHA-256 of exactly those bytes. A change only to private fields
  cannot change it. This is a content fingerprint, unsuitable as an edit
  counter or protection against A–B–A changes.
- Any refusal clears the entire result. The private 4096-byte input buffer
  is wiped on release. A future sender must use the explicit length and
  recheck that the authenticated session is still active before sending.

## G2 — read session and revocation

SettingsReadSession is the E2 entry point. The lower-level reader is private
to the backend translation unit. Keep a single noncopyable owner per device
for the entire boot, with serialized calls in the cooperative settings
context. No production ReadAuthority or network route is installed.

- ReadAuthority samples the remote session and ACL. LocalOwnerAuthority
  checks the local login against the registered device owner as described
  in [G9](MQTT-RPC-SETTINGS-CHANNEL.md#g9-owner-verification-and-session-cleanup).
  Require explicit local opt-in,
  verified device TLS, verified client WSS and an authenticated private
  session. Neither a configured CA nor a key proof establishes those facts.
- Resolve nonzero handles locally using exact identifiers. Device includes
  the broker profile, prefix and chip ID. Bind the verified principal,
  connection and authentication generation. Use fresh generations after
  reconnect and a strictly increasing session generation across principals
  during this boot. Reject reuse after close. Never accept these handles
  from JSON or reuse an authenticated context across boots.
- Resolve the grant independently by device and principal. Viewer, operator
  and admin each require the explicit settingsSafe grant. Change the grant
  revision on every policy change. Close immediately on disconnect, opt-out,
  logout or revocation even if the same rights are later restored.
- The adapter must verify the envelope including operation, sequence and
  route binding. Only live settingsSafe reads may consume the bound lease.
  Check time, both hops, identity and grant again after successful storage
  access. Expiry, clock rollback or lost authorization clears the output.
  Send synchronously on the same verified channel or discard the result.
- On both local targets PubSubClient 2.8 supplies topic, payload and length
  to mqttCallback. No retain bit is available there. Delivery stays Unknown
  on this path, so protected reads must stay disabled.

## G3 — observing MQTT delivery in isolation

RpcMqttDelivery.h contains an E2-only adapter for the installed PubSubClient
2.8. The production MQTT client remains unchanged. No subscription, response,
local permission switch or verified transport is enabled by this work.

MqttDeliveryClient borrows the underlying Arduino Client and the G2 session.
Both must outlive it. Configure its mqtt() instance before connecting, keep
the transport fixed, and use poll() exclusively in one cooperative context.
At callback entry, takeDelivery(topic, length) checks the current frame once.
Only a complete QoS 0 PUBLISH without DUP or RETAIN and with matching lengths
can yield NonRetained. Retained and unknown deliveries cannot read storage.
The adapter observes the fixed header as the library reads it, with constant
state and no payload copy. It depends on one packet per loop and byte reads.
Review library upgrades before use.

Partial reads that time out close the transport. Stop, reconnect and reads
outside poll close the read session. The authority must still invalidate
on logout, revocation and connection changes. A clear RETAIN bit describes
only the received frame. G2 independently requires clean session evidence
and a verified broker policy rejecting retained publishes on request routes.
Both default to false and are rechecked before releasing the snapshot.
The authenticated envelope, sequence, lease and exact route remain required.

## G4 — settingsSafe inner messages

RpcSettingsProtocol.h and the Extended client's mqttSettingsSafe.js agree
on the following inner messages. Use only within an authenticated private
channel that covers direction, the exact topic, session and all message
bytes. There is no plaintext MQTT entry point. Do not send these buffers
directly. Actual channel overhead and board resource use still need measurement.

| Direction | Exact route under `/<prefix>/<chipId>/rpc/v1/<principal>/settingsSafe` | Bytes |
| --- | --- | --- |
| Request | /get | 01 01, then a nonzero 32-bit sequence in network order |
| Success | /reply | 01 81, same sequence, 32 bytes of public revision, then 1–223 bytes of G1 JSON |

Each segment for prefix, chip ID and principal uses 1–100 ASCII letters,
digits, underscores or hyphens. Both complete topics must fit 160 bytes.
The principal is an opaque routing identifier assigned by the trusted
authority. Resolve Target locally using the same binding as G2. Supply
Incoming only after independent verification of the channel and route.
The adapter must provide the exact topic length and G3 delivery result.
No request can choose the response address or request additional fields.

The request is exactly six bytes. The sequence is also the correlation
ID within a session. Use a single sequence allocator across operations.
Errors stay local and clear the reply. A future sender must deliver an
allowed result immediately within the same verified session or discard it.
The SHA-256 revision identifies the public JSON bytes only. The mandatory
authentication layer remains responsible for origin and integrity.

## Verification and next gate

Run /usr/bin/python3 tools/run_rpc_host_tests.py --case rpc_settings_snapshot
with the same ArduinoJson 6.18.0 dependency as E2. Tests use the production
reader and E2 writer over synthetic storage. They cover policy, expiry,
replay, stale output, active writes, damaged storage, name escaping,
bounds and independence from hidden settings.

Run the same command with --case rpc_settings_session for G2. Synthetic
authority samples exercise admission, cross-device and cross-principal
denials, replay, ACL changes, and loss of authority during storage access.
These tests exercise the decision and file read only. Actual authentication,
local consent controls and broker enforcement remain unverified.

Run --case rpc_mqtt_delivery to compile the installed PubSubClient.cpp
against an in-memory Arduino Client and the real G2/E2 backend. Set
PUBSUBCLIENT_SRC to the 2.8 src directory if it is outside .pio/libdeps.
Only the library build permits its existing publish_P sign comparison
warning. The adapter and test retain -Werror. The fixture checks consecutive
packets, single and multibyte remaining lengths, QoS 1 acknowledgements,
retained data, replay, timeout, reconnect and an unchanged HELLO payload.
The fixture supplies synthetic authority and envelope evidence. It exercises
neither actual TLS nor a broker, production Classic handlers or the PWA.

Run --case rpc_settings_protocol for G4. The matching client suite is
tests/mqtt-settings-safe.test.js. Both use the same request and response
bytes for a synthetic Cyrillic name. Repeat both suites after changes to
the projection, route or message layout.

Before exposing anything, verify a real transport with trusted delivery
metadata, per-device and principal ACLs, local consent, session revocation
and resource bounds on both boards. Keep other documents private until
each has an explicit projection. No changes to the existing deployment
are needed to run the host tests.
