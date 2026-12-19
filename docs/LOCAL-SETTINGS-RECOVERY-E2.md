# E2 — single-file LittleFS recovery (pre.11 candidate)

This lab mode adds IOTM_RPC_LOCAL_SETTINGS_RECOVERY=1 to the existing
IOTM_RPC_LOCAL_SETTINGS_TRANSACTION=1 profile. Keep the existing key
proof flag for the owner's test. E1 without the new flag stays pre.10.
Firmware 500, the embedded web version, RPC permissions and MQTT messages
are unchanged. No new remote write operation. The standard file handler
reserves .rpc-settings.* even after switching profiles.

## Durable decision

One cooperative writer in the reviewed standard web profiles. Same-volume
LittleFS replacement rename must be atomic and successful close must sync
the file. No concurrent editors, external modifications or hostile storage
are assumed. There is no transaction across different settings files.

- /settings.json remains authoritative until a verified decision. A
  byte-identical save updates RAM without a flash write. Both the WS and
  SoftRTC writers check the boot digest against freshly read live bytes.
- /.rpc-settings.next is exclusively created. Prepare an envelope with
  four literal bytes IOT2, SHA-256 of the prior live bytes, 1–4096 bytes
  of validated candidate JSON, and SHA-256 of all preceding envelope bytes.
  Read it back and verify the complete size and digest. SHA-256 checks
  consistency and does not confer authorization.
- The atomic rename of that envelope over /.rpc-settings.commit is the
  durable decision. Only then may the verified candidate be installed.
  The old live file is still intact. Re-read the envelope, write its
  payload to Next, verify, rename Next over live and verify live again.
  Only this verified result publishes new RAM state. An uncertain rename
  or later failure returns Unknown and blocks both writers for the boot.
- The decision remains as an independent, verified copy of the latest
  settings. The next decision replaces that copy only while the previous
  generation is still live. There is no rollback history or remote receipt.
  This mechanism duplicates sensitive settings on flash. Treat the whole
  filesystem as private and never send its contents in bug reports.

## Boot before globalVarsSync

E2 disables auto-format on the ESP8266 mount. ESP32 begin defaults to
formatOnFail=false. The original mount result is used once. A legacy
/.rpc-settings.tmp blocks automatic processing. The inspector validates
file type, native and open sizes, complete reads, digests, JSON and the
E1 minimum fields. It never infers a decision from a staging file.

| UART suffix after Local settings recovery E2 | Action |
| --- | --- |
| READY | Verified live is current. No flash mutation. |
| PREPARE_ABORTED | Verified live remains current. Removed a bound, verified but undecided envelope or a confirmed empty Next entry left by exclusive create. |
| COMMIT_REPLAYED | Verified decision, live missing or matching the exact predecessor digest. Install the decision. Reuse a full matching payload or rewrite only a confirmed prefix. |
| LIVE_READ_ONLY_MANUAL_REVIEW | Live is current but an unrecognized nonempty Next remains. Preserve it, allow normal loading and block both transactional writers. |
| MANUAL_RECOVERY_REQUIRED / FS_UNAVAILABLE | No safe startup decision. Stop before normal configuration and services. Preserve files and investigate locally. |

If an installation fails the decision survives for another boot. Insufficient
space after the decision can require manual intervention. Do not delete
files to force READY. A downgrade to pre.10 or a filesystem replacement
does not participate in E2. Do not mix writers or restore a subset of files.

## Resources and verification

The decision occupies up to 4164 bytes. Budget for live, decision and
Next simultaneously, plus LittleFS metadata and copy-on-write headroom.
One heap workspace holds 4164 data bytes plus its length, with an 8192-byte
JSON pool during validation and the existing bounded candidates during
saves. These are allocation bounds, not a board heap measurement.

Run /usr/bin/python3 tools/run_rpc_host_tests.py. On ASUS, 26/26 suites
passed with default ASan/UBSan. Explicitly select local_settings_recovery,
local_settings_recovery_backend and local_settings_littlefs with --case
to require the optional local dependencies. ARDUINOJSON_SRC points to
ArduinoJson 6.18.0/src and LITTLEFS_SRC to the SDK directory with lfs.c
and lfs_util.c when the runner cannot locate them.

- 9357 synthetic interruption, read failure, storage exhaustion, repeated
  boot, recovery interruption and preservation checks. Both cooperative
  writer paths also ran with real ArduinoJson and stand-in SDK calls.
- ESP8266 core 3.0.2 LittleFS on a RAM block device, two saves including
  a 4096-byte candidate. 488 snapshots halfway through and after program
  or erase operations. 240 replayed, 244 aborted preparation, four were
  already current. All second remounts returned READY without mutation.
  The simulation cannot establish physical power-loss behavior.

The installed Xtensa compilers produced separate objects for Main,
RpcSettingsBackend, EspFileSystem, StandWebServer and MqttClient for
both reviewed boards in default, E1 and E2 modes (30 compilations).
No complete firmware link, upload or hardware test was performed.

## Owner checks

Use only backed-up test boards with safe loads. Build esp8266_4mb in
VS Code and use a local firmware-only upload. Check pre.11, READY, local
save, COMMITTED_VERIFIED, a normal restart, READY and fresh /info with
the same ID and changed name alongside low uptime. Record free and minimum
heap, largest block, loop delay and watchdog. Repeat on esp32_4mb and
check SoftRTC separately. No filesystem upload, erase, OTA, re-enrollment
or intentional interruptions. Stop and preserve evidence on any unexpected
status. Physical fault injection needs separate owner approval.

### Owner observation, 2026-12-19

ESP8266 esp8266_4mb, b2ca1fc8edc1-dirty, 0.15.2-beta.1-pre.11,
firmware 500, web 502. The owner confirmed READY and successful loading
of a name saved before this build. Client.4 showed a fresh /info with
the matching version and revision, heartbeat, three widgets and three
values. Free heap was 30464 B at scenario load and 24904 B at heartbeat.
These are two samples. Uptime was absent from the report.

That build covered startup only. On c2d91266c68e-dirty, same profile and
versions, the owner then observed READY, 30464 B at scenario load and
25072 B at heartbeat with 53 seconds uptime. A local rename reported
COMMITTED_VERIFIED. Client.4 received a fresh /info with the new name
and unchanged device ID. Heartbeat showed 24936 B, with three widgets
and three values still present. These samples do not measure peak usage.

The second report ends before a confirmed post-save reboot. Persistence
across a normal reboot, the recovery replay path, SoftRTC and ESP32 still
need separate evidence. Remote RPC stayed off.
