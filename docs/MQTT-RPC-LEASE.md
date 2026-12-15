# RPC session lease groundwork

The policy checkpoint f169495 was pulled and all 15 policy assertions passed on the user's ASUS. This change adds an independent host-testable lease component; no MQTT endpoint, authentication, key provisioning, storage writer or runtime integration is added.

SessionLease holds one short-lived lease after authentication and principal/device/session binding. Maximum lifetime is 60 seconds, chosen as a provisional default for management requests, not for an entire editing session. Opening a new lease discards the old local sequence state. Only the trusted authentication layer may open it after a fresh authenticated session establishment. Invalidate on MQTT disconnect, logout, opt-out, key revocation or boot; never accept an old authenticated session after reopening. Do not call consume on unauthenticated packets. Use a trusted monotonic 64-bit clock (not wall time, raw 32-bit millis, or client-supplied timestamps). Expiry and clock rollback close the lease. Positive increasing sequence numbers may have gaps; repeats and older numbers are denied. A consumed sequence cannot be reused even if a later operation fails. Do not wrap the sequence counter. Lost acknowledgements must be handled by a separately authorized transaction-status query, not automatic resubmission of a write.

The lease itself contains no identity, secrets, nonce generation, cryptography, persistent replay cache, or locking. A future integration must provide authenticated session binding, exclusive serialized access, platform-specific monotonic clock extension, fresh session establishment, and tested standard cryptography. AES-256-GCM remains a design candidate, not an implemented protocol. Independent device management keys, secure local provisioning, revocation and separation from MQTT passwords are requirements. No custom cryptographic primitives. Keep remote writes disabled until authentication and durable storage gates are passed.

Host test from repository root:

```sh
g++ -std=c++11 -Wall -Wextra -Werror -pedantic -Iinclude tests/host/rpc_session_lease_test.cpp -o /tmp/iotm-rpc-lease-test
/tmp/iotm-rpc-lease-test
```

25 assertions passed in the host development environment. This does not verify ESP builds, MQTT security or flash writes. Firmware version stays 0.15.2-alpha.1; no reflashing necessary.
