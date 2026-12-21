# J2 — detached scenario parsing and activation

The experimental bridge in LocalScenarioActivation.h is disabled by
default. IOTM_LOCAL_SCENARIO_J2=1 must be consistent across translation
units because it changes the IoTScenario class layout. No production
command, boot hook, filesystem reservation, version bump or PWA write
was added. The existing local save command retains its legacy behavior.

## Execution boundary

- Use one serialized owner of the live engine and J1 store. Exclude all
  other file writers throughout the call. Entering during event execution,
  a deferred reload, another activation or unavailable J1 is blocked.
- J1 creates and checks the stage. The bridge opens only Next and passes
  it to a separate IoTScenario through a bounded reader. The same lexer
  and AST builder as the firmware parse the new tree. No expression runs.
  The reader checks size, strict UTF-8, NUL, read completion and close.
  The digest covers the original bytes including any leading BOM.
- J3 adds item and command checks during parsing (see LOCAL-SCENARIO-J3.md).
  The caller must still check the specific revision, local authority,
  registry consistency, application policy and resource limits.
  The callback in host tests is synthetic. The live engine can still
  handle events during approval. A queued legacy reload vetoes approval
  and runs after the transaction releases the engine.
- Only Stored after J1 readback replaces the dispatch index by a vector
  swap. Its previous roots are then destroyed. No onStart, global
  reconfiguration or other synthetic events are generated. Restore uses
  the same path. Unchanged does not force reactivation.
- Rejection, conflict or Unknown leaves the running tree in place.
  After Unknown the live file may already be newer than RAM. J1 blocks
  further writes until inspection. Do not infer activation from file
  equality alone. A separate startup and reconciliation path is required.

## Parser ownership and limits

Dispatch pointers are registered in postorder. The root returned to the
top-level parse loop owns all descendants, even an if in its condition.
Failed top-level parsing removes every dispatch entry added by the failed
tree before traversal or destruction. This fix and iterative comment
skipping apply to both modes. The legacy loader continues to keep complete
rules parsed before the error.

Candidate limits for this prototype are 8192 source bytes, 256 token reads
including EOF, 8 simultaneous ParsePrimary calls, 64 identifier bytes,
32 number bytes and 512 decoded string bytes. The browser's 512 KiB editor
limit is independent. The candidate parser rejects skipped top-level text,
incomplete calls, malformed decimal tokens and unclosed strings. On ESP8266
the guarded lexer also checks stack watermark, heap and largest free block.
These are provisional thresholds. The existing AST, String and vector
allocations can still exhaust memory. Measure both trees, stack, heap
fragmentation, loop latency and watchdog behavior before deployment.

## Verification

Run `/usr/bin/python3 tools/run_rpc_host_tests.py --case local_scenario_activation`.
Both variants compile the actual IoTScenario.cpp against synthetic Arduino
and item interfaces with ASan/UBSan. J2 uses the SDK LittleFS RAM volume
and J1 save/restore. Cases include malformed nested rules, reentry, deferred
reload, failed or altered reads, stale revisions, denied approval, an 8192
byte file with split UTF-8, empty restore and lost acknowledgement.

Standalone parser objects compiled for ESP8266 core 3.0.2 and ESP32 core
2.0.14 with J2 disabled and enabled. The Xtensa LX106 build also instantiated
the activation bridge with LittleFS and BearSSL. ESP32 storage, linked
firmware builds, hardware execution and resource peaks remain unverified.
