# Pre.10 local settings writer — increment A (candidate)

Baseline: 9af1612 (feature/mqtt-extended). This increment does not change
the release identifier and must not be treated as a completed pre.10 release.

The existing opt-in local settings save keeps its validation and verified
commit behavior. A cooperative writer lease models three states: idle,
active and recovery required. An unknown result or an unclassified exit
after acquisition leaves the lease blocked for this boot. The lease is
introduced for the existing local transaction in increment A. It is a
single-execution-context guard, not a cross-task/cross-core mutex.

No new network operation or administrative permission is introduced.
No changes to API.cpp, local profiles, configuration templates, key
storage, or build generators are included.

Remaining local writer audit:
- The default/legacy SoftRTC path still uses the legacy sync helper;
  increment B covers only the reviewed opt-in local transaction mode.
- Review legacy sync and configuration-save behavior on supported profiles.
- Treat firmware update/restore separately; never weaken existing recovery
  or assume a multi-file update is atomic.
- Before declaring shared writer coordination complete, cover all local
  persistence callers and review the execution context of each. Do not
  change asynchronous profiles until their concurrency is verified.

Verification: the new host suite is registered in the existing runner.
The candidate is not compiled for ESP8266/ESP32 or hardware-tested.
Production/default profiles and remote administration are unchanged.

## Increment B (candidate): SoftRTC local timezone update

The reviewed opt-in local transaction mode uses one cooperative writer
gate and the same verified publication helper for the existing local UI
save and the internal SoftRTC timezone update. The latter modifies only
the integer UTC offset (-12 through +14). It prepares durable settings
from the current file and active settings from the current RAM snapshot,
preserving unrelated fields separately. Both serialized candidates must
be valid and bounded before any write; allocations can fail safely.
The JSON document is reused, but an additional bounded serialized
candidate (up to 4096 bytes) may increase peak heap usage. Measure free
and minimum heap on ESP8266 before enabling this mode in regular use.

If durable bytes are already identical, the narrow timezone save avoids
another Flash write. Active RAM and SoftRTC's effective offset are updated
only after verified success. A failed save keeps the previous offset and
allows another attempt no more often than every five minutes while the
command continues to run. An unknown outcome still blocks writes through
this gate for the boot. No authentication policy or network interfaces
are changed. Legacy/default builds retain their existing behavior.

The publication test uses synthetic backend and RAM fixtures; it checks
publication after verification, exact no-op, known write failure,
uncertain outcome, existing staging file, and shared-gate behavior.
It is not an ArduinoJson, filesystem, heap, or hardware test. Confirm the
execution context of all writers and actual MCU builds before broader
integration. The release identifier is intentionally unchanged.

## Increment C (candidate): keep the lab write boundary explicit

The old settings-sync helper and legacy updater/restore sequence are not
coordinated by the transactional writer. In the opt-in reviewed local
transaction mode, the sync helper refuses direct persistence and the
legacy update entry and independently declared updater/restore helpers
refuse the operation before changing files or starting the update. The
default profile retains the existing behavior. The setting is not a
general filesystem sandbox or a way to bypass firmware authentication.

The legacy updater may replace the entire filesystem, so its restore
sequence is deliberately not redirected to a live-file-only transaction.
While testing this mode, use local firmware-only development uploads
after a backup; do not upload the filesystem or perform a full erase.
Do not treat this restriction as completion of update recovery. The
existing AP settings save and legacy WS path remain governed by their
previous mode checks. SoftRTC uses the reviewed transaction in this mode.

The host runner now compiles the mode-policy test both with the default
flag and explicit opt-in. This checks the real compile-time policy but
does not compile or exercise the MCU updater itself. Review other
potential writers and execution contexts, verify both board builds,
and measure heap before any broader rollout. No remote-admin change.
Release identifier remains unchanged pending actual builds and hardware
validation; the full pre.10 release is not claimed.

## Increment D: ESP8266 build checkpoint (user report, 2026-12-18)

Code revision: 4473e935fb0fde0c046212a55887d65407dcfab1.
On ASUS, the user reported 21/21 host suites passing with the system
Python, and a successful esp8266_4mb test-profile build through binary
generation. Both existing opt-in flags, IOTM_RPC_KEY_PROOF=1 and
IOTM_RPC_LOCAL_SETTINGS_TRANSACTION=1, were present.

| Metric | Used | Capacity | Utilization |
| --- | ---: | ---: | ---: |
| Static RAM (build report) | 46888 B | 81920 B | 57.2% |
| Program Flash (build report) | 556987 B | 1044464 B | 53.3% |

The reported SDK elf2bin.py emits Python SyntaxWarning messages but
continues generating the binary. The build report is not a measurement
of runtime heap, largest free block or transactional peak allocation.
ESP32 compilation, physical ESP8266 boot, verified authenticated local
save and persistence after an ordinary reboot still require evidence.
Interrupted-write and power-loss recovery remain unverified. Use
backed-up test hardware with safe loads, firmware-only local upload,
and keep remote administration disabled. No release version change.

### Increment D follow-up (owner report, before E1)

On ESP8266 esp8266_4mb, 4473e935fb0f-dirty, release
0.15.2-beta.1-pre.9+testing.1 (firmware 500, web 502), the owner saw
COMMITTED_VERIFIED and the locally changed name survived a normal reboot.
Separate heap readings were 30640 B at startup, 24672 B in heartbeat and
21.83 kB after saving. No minimum was measured. This leaves ESP32, DST
persistence and interrupted writes unverified.

## Increment E1 — read-only inspection at boot (pre.10 candidate)

Only IOTM_RPC_LOCAL_SETTINGS_TRANSACTION=1 runs the inspection. After the
maintenance exit and before globalVarsSync(), use the original mount result
once. An unmounted filesystem skips both reads. The inspector reads only
/settings.json and /.rpc-settings.tmp. It never creates, promotes, removes
or repairs either file. It logs one fixed line without file contents.

    Local settings boot recovery: READY (live=JSON_OBJECT, stage=NOT_FOUND)

Both the authenticated local WS save and SoftRTC timezone save start
blocked. Only this pair permits the existing checks and cooperative writer
lease. FS_UNAVAILABLE, LIVE_REVIEW_REQUIRED and STAGE_REVIEW_REQUIRED
keep both blocked for this boot. A second inspection cannot change the
decision. An Unknown transaction still closes the runtime gate. READY
cannot identify a previous commit. Remote administration stays disabled.

### Input and compatibility

- Reuse one 8192-byte ArduinoJson pool, released before normal loading.
  Each file must be 1–4096 bytes. Check the root object, every remaining
  byte (only space, tab, CR or LF), final position and size. Lookup, open,
  read and allocation failures cannot grant write access.
- JSON_OBJECT requires the same minimum as an opt-in WS save, a valid
  device name and nonempty string weblogin and webpass. Three historical
  templates (c099a48, eab77bd, 9af1612) have these fields. No MQTT
  prefix or timezone is required. The check uses ArduinoJson's grammar
  and does not validate every setting. The timezone writer repeats the
  live check before preparing durable bytes.
- Legacy web loading can use defaults for missing credentials or disable
  authentication with empty fields. Such files still load as before, but
  E1 blocks both transactional saves. The default build is unchanged.
  globalVarsSync() still reads live independently. It returns on "failed",
  but other malformed or oversized input can reach JSON helpers that
  rebuild partial RAM data while adding id, ip and root. Blocking writes
  does not guarantee usable runtime configuration.

### LittleFS boundary

Both Arduino exists() wrappers can hide errors. The opt-in backend checks
the stage again immediately before exclusive creation. A failed open gives
no ownership, so transaction cleanup cannot delete someone else's stage.

- ESP8266 Arduino 3.0.2 (PlatformIO 4.0.1) uses lfs_stat on the mounted
  global LittleFS implementation. Only LFS_ERR_NOENT means missing.
  LFS_O_CREAT | LFS_O_EXCL avoids truncation. This depends on core
  internals (FS::getImpl, LittleFSImpl::getFS and _mounted). Native writes
  bypass the Arduino wrapper's optional timestamp attributes.
- ESP32 Arduino 2.0.14 (PlatformIO 6.6.0) checks the mounted spiffs
  partition and uses stat under /littlefs. Only ENOENT means missing.
  Creation requests O_CREAT | O_EXCL. These are the current begin()
  defaults. Recheck error mapping and exclusive creation on SDK or mount
  changes. Neither adapter supplies cross-task locking or a commit journal.
- The read-only guarantee begins **after** mounting. Mount policy is
  unchanged. On ESP8266 LittleFSConfig defaults to auto-format on mount
  failure. ESP32 begin() defaults to formatOnFail=false. Do not induce
  mount failures or power cuts. Preserve backups and stop on any non-READY
  result. Recovery and selection of a generation are outside E1.

### Verification on ASUS

System Python, default ASan/UBSan, 21/21 before E1 and 23/23 after.
The new policy suite covers 33 cases. The backend suite compiles the real
inspector and save functions with ArduinoJson 6.18.0 and an in-memory
ESP8266 SDK stand-in. It checks boundaries, short reads, memory pressure,
lookup and creation failures, preserved files, both writers and Unknown.
It uses the local PlatformIO dependency or ARDUINOJSON_SRC pointing at
ArduinoJson/src. Without that dependency the runner reports a skip.
Requesting --case local_settings_backend explicitly requires the library.

Both installed Xtensa compilers passed syntax-only checks of Main.cpp
and RpcSettingsBackend.cpp with and without the two test flags.

### E1 hardware follow-up (owner report, 2026-12-19)

ESP8266 esp8266_4mb, 98aafa1e4079-dirty, pre.10, firmware 500, web 502.
The owner reported READY, a local rename with COMMITTED_VERIFIED, an
ordinary reboot and another READY. The PWA received a fresh /info with
the new name, the same device ID, Extended version and Git revision.
Heartbeat and widget counts were present. Remote administration stayed
disabled. Free heap was 30480 B at scenario load and 25000 / 24936 B
in two heartbeat snapshots. These samples do not establish a minimum.

The two PWA snapshots are 60 seconds apart and uptime also increased
by 60 seconds (326 to 386). They do not independently bracket the reported
restart. A fresh /info with the saved name and a low uptime immediately
after startup would tie the observations together. ESP32, SoftRTC DST,
minimum heap, watchdog under load and interrupted writes remain unverified.
