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
