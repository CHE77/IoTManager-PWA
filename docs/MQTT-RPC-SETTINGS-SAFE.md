# G1 — bounded settingsSafe read

Internal E2 backend only. The MQTT callback, subscriptions, proof exchange,
firmware version and rpc-disabled advertisement are unchanged. There is
no network request, HTTP route or PWA control for this read.

## Preconditions

Only the authenticated transport layer may eventually invoke readSettingsSafe.
It must supply local opt-in, verified private transport on both hops,
the exact bound device, authenticated principal and session, a validated
envelope, a document read grant, and trustworthy live delivery metadata.
Unknown delivery and retained requests are refused. No fields from an
unverified request, proof advertisement or heartbeat grant these rights.
An admin flag alone does not grant this document.

The caller must select the bound SessionLease and a monotonic 64-bit clock.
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

## Verification and next gate

Run /usr/bin/python3 tools/run_rpc_host_tests.py --case rpc_settings_snapshot
with the same ArduinoJson 6.18.0 dependency as E2. Tests use the production
reader and E2 writer over synthetic storage. They cover policy, expiry,
replay, stale output, active writes, damaged storage, name escaping,
bounds and independence from hidden settings.

Before exposing anything, verify a real transport with trusted delivery
metadata, per-device and principal ACLs, local consent, session revocation
and resource bounds on both boards. Keep other documents private until
each has an explicit projection. No changes to the existing deployment
are needed to run the host tests.
