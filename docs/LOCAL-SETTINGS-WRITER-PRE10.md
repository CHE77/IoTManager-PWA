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
