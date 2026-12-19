# G4 — settingsSafe client contract

The Extended client module src/lib/mqttSettingsSafe.js handles inner
messages only. Classic subscriptions, UI, service worker and caches stay
unchanged. No network adapter or production authority is enabled.

Use createSettingsSafeReader once per verified session. The trusted
currentSession callback returns the same frozen object while the profile,
connection, principal, device, grant and lease remain valid. Return null
on expiration or revocation. Replace the identity on every reconnect.
Derive root and principal from that authority. Never construct a session
from /info, a proof flag or fields received in a response.

- begin(sequence) takes a fresh positive uint32 from the session allocator.
  Send the returned topic and six bytes through a protected channel that
  authenticates the exact topic, direction, bytes and session. Never publish
  the returned plaintext. No automatic retries, queues or persisted frames.
- Routes are `/<prefix>/<chipId>/rpc/v1/<principal>/settingsSafe/get` and
  /reply under the same settingsSafe path. Each variable part uses 1–100
  ASCII letters, digits, underscores or hyphens. Full topics fit 160 bytes.
- A request contains 01 01 followed by the big-endian sequence. Success
  contains 01 81, the same sequence, the 32-byte public SHA-256 revision,
  and compact UTF-8 JSON with name and optional integer timezone. The
  complete inner response is bounded to 261 bytes. The fingerprint can
  repeat after a change back to an earlier value.
- accept(frame) needs verified session identity, authenticated bytes, exact
  topic and trusted MQTT metadata for QoS 0 with retain and dup both false.
  The adapter must enforce clean sessions and broker restrictions on retained
  requests. A matching frame consumes the pending read. Check the result for
  null. Display only the returned public fields while the session is current.
- cancel() drops a timed-out read. close() permanently invalidates the reader.
  Both discard outstanding asynchronous verification. The transport owns
  deadlines and must close the reader on disconnect, logout or revocation.

Run node --test tests/mqtt-settings-safe.test.js. The firmware counterpart
is tests/host/rpc_settings_protocol_test.cpp on feature/mqtt-extended.
The two suites pin identical request and response bytes.
