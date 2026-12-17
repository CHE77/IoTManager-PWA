# MQTT Extended RPC: authorization groundwork

## Verified checkpoint
Firmware 0.15.2-alpha.1, commit 50e3902d4aaed60b662ef8cfcf4f76eaafe06470. User reported 8/8 hardware checks on ESP8266 and ESP32: both updated; firmware versions and Git revisions displayed; RAM and uptime update; local name changes synchronized; widget control and graphs work.

## Scope of this commit
Host-testable decision policy only, not an authenticator, transport, request parser or flash writer. The header is intentionally not included in runtime code. No new subscriptions, exposed RPC endpoints, permissions, filesystem modifications, or firmware version change. Keep alpha.1 on test hardware.

## Contract
Preserve earlier IoTManager_PWA_Specification.md: versioned <root>/rpc/v1/ namespace; bind request/response routes to authenticated principals; do not trust clientId asserted in JSON. Remote management is disabled by default and requires local opt-in. Viewer, operator, and administrator permissions are distinct. Protected RPC requires a verified private encrypted path, correct device/principal binding, a validated envelope, a device-issued live lease, and replay protection. A rename additionally requires admin scope, a durable writer, an exclusive write slot, and a verified expected revision. The trusted implementation, not client fields, supplies these facts. An Allow result is a policy decision, never proof of flash persistence. Existing /info remains public metadata within its broker ACL, not a protected RPC response.

## Integration gates
1. Design and verify a standard authenticated encrypted transport for both microcontrollers, including per-device provisioning, rotation, revocation, and safe restart behavior. AES-256-GCM was proposed earlier; key format and nonce lifecycle are not finalized. Do not invent cryptography. Heartbeat session IDs are not cryptographic nonces.
2. Establish separate per-device credentials and explicit administrator ACLs; broad shared lab credentials cannot authorize production management.
3. Implement strict bounded request decoding and authenticated identity, expiry and replay handling; deny retained or otherwise stale commands. Validate on actual MQTT library and broker. No unbounded allocations or arbitrary file paths.
4. Implement and test local opt-in and a narrow durable settings-name writer; preserve all other fields; validate revision and coordinate with local editor; verify persistence and recover after power loss. HOMEd name-derived addressing requires review. Keep writes disabled until these tests pass.
5. Bind policy to the verified transport and writer, test authorization denials and resource limits on both ESP targets before adding remote rename UI.

## Host test
From repository root:
```sh
g++ -std=c++11 -Wall -Wextra -Werror -pedantic -Iinclude tests/host/rpc_access_policy_test.cpp -o /tmp/iotm-rpc-policy-test
/tmp/iotm-rpc-policy-test
```
Result in development environment: 15 assertions passed. These are tests of decision logic with synthetic evidence, not cryptography, real ACL enforcement, replay-cache behavior, firmware builds, or hardware tests.

## Verified pre.9 checkpoint and offline rename integration regression
On 17 December 2026 the user reported successful local name saving on ESP8266 pre.9 (9797fdbb6923) and the client.2 information panel displayed ESP8266-t in a fresh MQTT /info publication, unchanged ID 10995488-1458208, 24,464 bytes free RAM, uptime 2,471 seconds, and rpc-disabled / rpc-key-proof. This is a user-reported physical checkpoint, not a remote-write test.

The new rpc_rename_disk host suite combines the existing rename transaction and settings commit templates using synthetic POSIX files. 12 scenarios passed under C++11 ASan/UBSan, including exact preservation of fixture fields, stale-name conflicts, no-op saves without another replacement, invalid names, failed stage verification, failed promotion, existing stage, failed live verification, failed final readback and missing live file. The three tested header blobs match the pre.9 repository blobs. No firmware or version change; no hardware reflash required. The fixture is not a general JSON parser, LittleFS implementation, concurrency or power-loss test.

Remaining blockers for network mutation: the actual embedded name adapter is not wired into a single coordinated settings-writer service, legacy syncSettingsFlashJson still writes the live file directly, stage recovery has not been verified, and neither verified principal-bound private sessions nor distinct administrator broker privileges are deployed. Name equality is a compare condition, not a durable revision counter (ABA remains possible). Do not expose remote writes based on metadata or proof alone. Before deployment remove credential values from serial logs and use unique web credentials; the user's serial output demonstrates that existing Wi-Fi logging discloses secrets. No live credentials are included in this test or documentation.
