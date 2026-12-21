# J1 — local scenario storage and recovery

This is an isolated storage component with host tests. No production include,
boot hook, WebSocket command, MQTT grant, firmware version or PWA write.
The client.33 comparison remains a point-in-time read. The legacy command
/oiranecs writes the live file directly, reconfigures the controller and
triggers onStart. It cannot serve as a transaction acknowledgement.

## Contract

Use one Transaction per mounted volume in one execution context. Serialize
all file writers from version checking through readback. Reserve all three
/.scn-* names below, including against generic file management. Require
atomic same-volume replacement and durable close. A failed mount must
never trigger formatting. These assumptions are not enforced by the
existing firmware. Do not wire this component into a live profile yet.

Revision contains the SHA-256 of the exact config.json and scenario.txt
bytes, including any BOM and original line separators. Equality detects a
content change, not an intervening edit that restored identical bytes.
The digest is a consistency check only. A caller must bind the revision to
the controller and session, obtain explicit local approval and verify the
exact staged program without executing it. The Check callback must reject
unsupported syntax, incompatible bindings, resource limits and stale grants.
Host callbacks stand in for this policy. No such production validator is
enabled. Neither activation nor an onStart event follows a Stored result.

- Inspect live files and reserved names once at boot. Missing, invalid type,
  failed read or uncertain observation blocks the writer. An existing empty
  scenario is valid. The candidate source must supply exactly the declared
  bytes through read(buffer, count) in blocks up to 256 bytes. Enforce
  transport framing separately. Ordinary saves accept 1–524288 bytes.
  Restore can also reinstate an empty original.
- Compare the expected revision against the boot or last stored revision
  and fresh disk bytes. A conflict or identical target causes no write.
- Exclusively create /.scn-temp containing a 132-byte record and the exact
  original scenario. The record consists of ASCII SC01, the config digest,
  original digest, target digest and SHA-256 of the preceding 100 bytes.
  Re-read both the record and its payload. The payload must match the
  original digest. The backup may contain sensitive script literals.
- Exclusively create /.scn-next, verify its exact digest, check approval and
  verify the revision and stage again. Replace /.scn-backup with the checked
  temporary backup and verify it before replacing /scenario.txt. This keeps
  one predecessor. An aborted rotation may retire an older backup.
- Only the atomic /.scn-next to /scenario.txt rename commits. Verify live
  bytes, config, absence of stages and backup before reporting Stored. A
  failed rename or uncertain final verification returns Unknown. Block any
  further writes pending a new boot and reconcile by reading the files.
- Boot never promotes a stage or automatically restores a previous version.
  With a valid live file it may remove a bound pre-commit stage or an empty
  exclusive-create remnant. Preserve damaged, partial or unrelated artifacts
  for manual review. An explicit restore requires a matching backup, current
  revision and target digest. It uses the same staged validation, replacement
  and readback. Repeating with a fresh revision and identical target performs
  no flash write. The backup is retained, with no redo history.

## Evidence and remaining work

Run `/usr/bin/python3 tools/run_rpc_host_tests.py --case local_scenario_littlefs`.
The ESP8266 SDK LittleFS C implementation runs on synthetic RAM flash.
Five save and restore cycles cover 652 mid/end program and erase snapshots,
including an empty predecessor, interruption during cleanup and repeated
mounts. Additional cases cover stale input, modified config, damaged files,
lost acknowledgement, read failure, rejected approval, reentry and space
exhaustion. The settings regression reuses the same RAM fixture.

A standalone Xtensa LX106 object instantiated the store and transaction
with the installed ESP8266 3.0.2 SDK and BearSSL. This was a compile check.
Full builds, ESP32 VFS behavior, stack and heap peaks, watchdog latency,
concurrent writer exclusion and physical power-loss behavior remain open.
Before any device integration, add non-destructive parse and activation
checks. The current IoTScenario loader clears the old tree before parsing
and can defer loading during execution. A stored file cannot by itself
prove that the intended program is running.
