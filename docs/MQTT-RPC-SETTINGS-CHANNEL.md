# G5 authenticated records for settingsSafe

RpcSettingsChannel.h wraps the [G4 inner messages](MQTT-RPC-SETTINGS-SAFE.md).
RpcSettingsAead.h uses BearSSL on ESP8266 and Mbed TLS on ESP32. The client
uses Web Crypto. No runtime subscription, publisher, session establishment,
enrollment or local opt-in switch is enabled. Keep rpc-disabled.

## Record contract

| Field | Bytes | Meaning |
| --- | ---: | --- |
| Sequence | 4 | Unsigned big-endian G4 sequence, initially positive |
| Ciphertext | 6 or 39–261 | Complete G4 request or reply |
| Tag | 16 | AES-256-GCM authentication tag |

The request is 26 bytes. The largest reply buffer holds 281 bytes before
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
- Keep Workspace off the device stack. It is wiped on every return. The
  adapter borrows Material for one call. Its owner must close the lease and
  clear the material on expiry, logout, revocation, connection loss or
  replacement. Destruction also clears the material. Never restore a lease
  or key pair after boot. The final authorization check runs after sealing.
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
On a short write the adapter stops the connection, closes the session and
clears the supplied material. Other lifecycle events still require the G5
owner to release material.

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

Call settings_channel::revoke on denial, logout, expiry, credential
change or disconnect to close the lease and wipe both directional keys
and context. The owner must also handle idle expiry. Request checks
invalidate stale grants even during snapshot creation or sealing. They
cannot erase caller-owned material or recall already delivered data.
The browser demo simulates the same decisions without a network path.
