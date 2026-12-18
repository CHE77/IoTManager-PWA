# Pre.10 local settings writer — increment A (candidate)

Baseline: 9af1612 (feature/mqtt-extended). This increment does not change
the release identifier and must not be treated as a completed pre.10 release.

The existing opt-in local settings save keeps its validation and verified
commit behavior. A cooperative writer lease models three states: idle,
active and recovery required. An unknown result or an unclassified exit
after acquisition leaves the lease blocked for this boot. The lease is
currently used by the existing local transaction only. It is a
single-execution-context guard, not a cross-task/cross-core mutex.

No new network operation or administrative permission is introduced.
No changes to API.cpp, local profiles, configuration templates, key
storage, or build generators are included.

Remaining local writer audit:
- SoftRTC updates timezone and persists settings through the legacy sync
  helper. Keep live RAM and persistence consistent on failures.
- Review legacy sync and configuration-save behavior on supported profiles.
- Treat firmware update/restore separately; never weaken existing recovery
  or assume a multi-file update is atomic.
- Before declaring shared writer coordination complete, cover all local
  persistence callers and review the execution context of each. Do not
  change asynchronous profiles until their concurrency is verified.

Verification: the new host suite is registered in the existing runner.
The candidate is not compiled for ESP8266/ESP32 or hardware-tested.
Production/default profiles and remote administration are unchanged.
