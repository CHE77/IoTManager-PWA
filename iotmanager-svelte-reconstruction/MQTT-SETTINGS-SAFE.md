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

## G5 authenticated records

src/lib/mqttSettingsChannel.js wraps G4 with Web Crypto AES-256-GCM.
This is an isolated adapter. The app does not subscribe or publish.
The production authority, independent authenticated session setup, verified
TLS/WSS connections, broker policy and on-board resource checks are pending.

The trusted authority supplies a stable frozen identity, root and principal,
an eight-byte context and fresh non-extractable CryptoKey handles. sendKey
permits encryption only and receiveKey permits decryption only. Keys are
distinct, session-specific and exclusive to this channel. No raw key,
password, stored device key or proof flag may be supplied by the UI.
Never recreate a handle from old key material. The in-memory WeakSet
only detects reuse of the same object in this module instance.

Use one channel owner and a strictly increasing positive uint32 sequence.
begin reserves it before encryption. Cancelled and failed operations still
consume their numbers. A new authenticated session with new keys is required
before counter exhaustion. close on logout, expiry, disconnect, profile
change or revocation. The authority returns null immediately on loss of
access and releases all key references. No pending request survives close.

accept takes the ciphertext and trusted MQTT metadata with the exact local
session reference. Only a verified record enters G4. The complete topic is
authenticated, and the outer sequence must equal the encrypted sequence.
Use node --test tests/mqtt-settings-channel.test.js for the shared public
fixture, cancellation and identity tests. See firmware
docs/MQTT-RPC-SETTINGS-CHANNEL.md for the record layout.

## G6 MQTT.js lab transport

src/lib/mqttSettingsTransport.js takes ownership of a dedicated, connected
WSS client for one authenticated session. It never attaches to Classic.
The client must use MQTT 5 with clean sessions, no automatic reconnect and
no QoS 0 queue. The adapter checks the broker's explicit retain prohibition
and waits for an exact QoS 0 reply subscription before sending anything.
Identity, ACLs and certificate verification must be enforced independently.

Await ready, then read(sequence) for one read at a time. A timeout returns
null and consumes the reserved sequence. Disconnects, connection errors
and revocation cancel pending work. The caller must call close immediately
on logout or loss of permission and supply a new connection and authenticated
session after reconnect. The adapter never queues or retries a request.

Unit tests run with npm test. For the real loopback broker test, run
tools/run_rpc_mqtt_lab.py from the firmware checkout with this UI directory
as the argument. The runner provisions disposable local certificates and
launches scripts/test-settings-mqtt.mjs in Node. The test performs 42 reads
over 21 connections and verifies observer isolation. It exercises the module
outside the production UI. No browser or real-device enrollment is involved.

## G7 read-only controller settings

Classic shows SettingsSafe below controller information. With no dedicated
authorized transport, the panel only explains availability. Firmware
rpc-disabled, a stale heartbeat or an offline controller prevents reads.
Classic itself never subscribes to an RPC route or opens another connection.

The owner of an authenticated session must supply an opaque scope object
unique to the profile connection, the exact device root and an expiresAt
deadline in performance.now() milliseconds within the current 60-second
lease. Only give the panel a fresh, dedicated G6 transport. It owns the
read sequence and closes the transport on disposal or selection changes.
The authority must call close immediately on revocation. The ended promise
also clears idle snapshots. Each explicit read discards the previous result.
The panel only renders the public projection in memory. Never persist it
to saved profiles, offline previews, traces or the service worker cache.

Run npm run dev and open /lab/settings.html on the local Vite server for
the synthetic Svelte demo. The lab supplies in-memory G4 frames and simulated
authority. It makes no MQTT connection and is outside the production entry
graph. Switch controllers during a delayed read, retry a timeout and check
expiry. Use Новая сессия after the test lease expires.

Select Разрешение владельца for the G8 local owner simulation. The
60-second budget includes time spent deciding. Deny, or allow and read,
then revoke during a refresh. The panel must immediately discard the
snapshot and ignore late replies. Changing devices or starting another
session requires a new decision. These controls are a separate simulation
of a trusted local action and cannot approve a real device or broker session.

Run node --test tests/settings-panel.test.js for selection and lifecycle
tests. The G6 broker runner also feeds real G6 results through the panel
state module in Node.

## G10/G11 interactive MQTT lab

From the matching firmware checkout, supply the absolute path to this
client directory. Use the installed development dependencies.

```sh
/usr/bin/python3 tools/run_rpc_mqtt_lab.py /path/to/iotmanager-svelte-reconstruction --interactive
```

Open the printed owner URL and select Открыть страницу чтения. Keep
both tabs open. Start a session and allow reading in the owner tab. The
reader should now obtain Теплица and UTC+02:00. Revoke in the owner tab
and check that the snapshot disappears. A new session requires a new
decision. The 60 seconds include time spent deciding. Closing the last
owner tab ends its grant. Stop the temporary lab with Ctrl+C.

This mode serves an in-memory Vite build on two separate loopback HTTP
origins. The reader tab uses Web Crypto, the G5 channel, G4 projection
checks and the real SettingsSafe panel. Node owns the MQTT.js connection
and temporary TLS credentials. It relays binary records on two fixed
topics. Owner decisions reach G9 on a separate local pipe.

POST /reserve/{epoch} returns a four-byte big-endian counter shared by
all reader tabs. Only one reservation or read can be outstanding. A
reservation expires after three seconds and the counter is never reused
in that session. POST /read/{epoch} carries a 26-byte encrypted request
and returns a 59–281 byte encrypted response as application/octet-stream.
The browser accepts a snapshot only after verification. Reloading the
reader or closing a tab must never reset the connection counter.

Use a trusted workstation. Both endpoints use public interoperability
fixtures. The lab has no private session establishment. Anyone who knows
the test vectors can reproduce them. No production PWA route is added.

Use --check-live instead of --interactive for automated HTTP and broker
checks including two independent readers and a full minute of idle time.
The check runs the browser module in Node. In Chrome, try reloading and
opening a second reader before revocation. Both views should clear.
Omit both flags to run the original G6 reconnect suite.

## H1 name preview

The live and in-memory lab pages show a local draft after a verified
snapshot arrives. Both the G4 reader and the draft use the same UTF-8
validation rules as RpcNameValidation.h. Count up to 96 bytes, preserve
internal spaces and reject leading or trailing ASCII spaces, control and
directional formatting characters and unpaired surrogates.

The preview holds the old and new name and the public snapshot revision
only in memory. Refresh, disconnect, expiry and revocation dispose of the
entire draft. The public revision cannot authorize a future write.
Neither the reader nor Classic can submit the preview.

## H2/H3 live owner rename

In the G11 live lab, allow reading and select Изменить имя на стенде on
the owner page. Review the old and new names, select Сохранить на стенде
and confirm. The owner uses a separate local HTTP route. This changes
only the synthetic controller until the launcher exits. Anyone with
local access to the owner URL can act as the simulated owner.

The owner snapshot supplies the writer generation. A rename contains
that generation (four bytes, big-endian), a 32-character lowercase hex
operation ID and 1–96 UTF-8 bytes. The reader gets an invalidation
event without a name and must read again through the verified channel.
Try loading the same version in two owner tabs. After one saves, the
other must reload before editing the updated version.

If the response is lost, use Проверить результат in the same owner
tab, starting another session when needed. Only the operation ID is
sent for this check. It stays in memory across session changes and is
lost on page reload. The temporary device stores eight receipts.
Confirmation covers the operation, while the name shown is current.
An absent receipt cannot establish failure. Review the current name
before making another change. The client never retries automatically.

## H5 automatic browser check

From the matching firmware checkout run

```sh
/usr/bin/python3 tools/run_rpc_mqtt_lab.py /path/to/iotmanager-svelte-reconstruction --check-pwa
```

The launcher needs local google-chrome or chromium and the G11 lab
dependencies. Use --with-pwa on tools/run_rpc_regression.py to include
this check alongside the existing five groups. No preview server or
physical controller is required.

Two owner tabs open the same generation. The test confirms one edit,
rejects the other and reads the committed name via the G11 channel.
Only the test runner maps this verified name into synthetic /info on a
separate loopback broker. The browser receives metadata through the
normal Classic WebSocket connection. It must preserve the selected ID,
display the name as text and keep controls unavailable without activity.
The test restarts the simulated controller, supplies stale retained
metadata, verifies a fresh update and reloads the production shell
offline. The legacy device, alias and timestamped name must survive.

The test uses an isolated Chrome profile and a temporary build. It
does not change the installed app, saved profiles, production MQTT
permissions or the interactive lab. The Classic fixture has loopback-only
listeners with topic ACLs and no authentication. Use synthetic data only.
