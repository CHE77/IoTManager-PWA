# J3 — staged scenario references and commands

J3 runs inside the optional J2 activation bridge for save and restore.
It has no new transport or production switch. Legacy boot and reload still
use the original parser policy. A J1 no-op does not parse the live file.

## Validation

- Match references against the loaded IoTItems registry. Require one local
  item with both the dispatch hash and the exact ID. Reject duplicate IDs,
  hash aliases, missing items and remote items. onStart, onInit and onWifi
  are read-only events. They may be absent or represented by one temporary
  nonlocal item. A local shadow is rejected.
- Check both branches and nested expressions without executing the AST.
  Only item variables can be assignment targets. Track referenced items
  during parsing and recheck identity and subtype before and after the
  approval callback. Free the temporary list when validation ends.
- The optional BindingIssue output holds the first binding error and
  one-based source line. CR, LF and CRLF count as single line separators.
  A changed binding reports the first reference. None means no binding
  error was recorded. Always use the transaction result for success,
  syntax failures, conflicts and uncertain writes.

## Supported subset

| Receiver | Commands |
| --- | --- |
| Local item | getIntFromNet(), doByInterval(), setInterval(interval) |
| Timer | stop(), reset(), continue(), int(interval), setInitCountDown(count) |
| ButtonOut | change(), pulse(duration) |
| Buzzer | notone(), tone(frequency, duration), tones(frequency, duration, ...) |
| System | Zero-argument time/date, network status and uptime queries enumerated in Bindings::query |

Arguments must be integer literals exactly representable as the runtime
float. The signed interval range is -2147483647 through 2147483 to allow
negation or conversion to milliseconds. Other values are nonnegative
through 2147483647. Pulse duration and single-tone frequency must be
positive. Sequences require at least one pair and positive durations.
Unknown commands, dynamic arguments, exit and mutating system calls
are outside this subset. Extend contracts alongside dispatcher tests.

## Integration limits

The caller must serialize registry changes and storage writes throughout
activation, establish that the registry matches the approved configuration
revision, and enforce local authority, module policy and resource limits.
Validation does not predict actuator effects, type-check arbitrary value
expressions, guarantee memory availability or monitor later changes.
Keep activation disabled until boot recovery and writer coordination are
integrated and board limits have been measured.

Run `/usr/bin/python3 tools/run_rpc_host_tests.py --case local_scenario_activation`
for the legacy and guarded parsers, synthetic registry, rejection and
restore tests. These tests use a RAM-backed LittleFS volume.
