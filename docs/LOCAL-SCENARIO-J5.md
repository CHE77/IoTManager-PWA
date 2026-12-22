# J5 — read-only validation of a local scenario draft

The experimental J4 coordinator now accepts an immutable in-memory draft
for a synchronous preview. No transport, browser upload, application
approval, build profile or version change was added.

## Contract

Call `Coordinator::preview(expected, target, bytes, size)` only after a
successful startup. The caller owns the exact buffer through return and
must bind it to the intended controller, session and request. Use the J1
revision for expected and SHA-256 of the original bytes for target. Never
normalize line endings or strip a BOM before computing the digest.

- Reject busy or inactive owners and stale caller revisions. Accept 1 to
  8192 bytes. Check the full digest, UTF-8 and embedded NUL before parsing.
  Skip only a leading UTF-8 BOM when feeding the lexer.
- Check both live digests and absence of stages before and after the
  detached parse. Use the same parser, resource checks and binding rules
  as startup, staged save and restore. Recheck referenced module identity
  and subtype after the last storage read.
- Release the candidate without executing any expression or swapping the
  dispatch index. No backup, stage, file mutation or approval callback
  participates. A successful report cannot authorize a later save.

## Interpreting the report

The result contains only enum values and a one-based line, with zero
when no source location applies. CRLF, CR and LF each advance one line.
Do not serialize native struct layout or ordinal values as a protocol.

| Code | Meaning |
| --- | --- |
| Valid | The checked bytes passed against the current revision and loaded items. |
| Conflict | The caller supplied a different configuration or installed script revision. |
| Blocked | Coordinator or engine unavailable, including reentrant requests. |
| Storage | The mounted store could no longer be verified. The coordinator stays blocked until reboot. The running script is untouched. |
| Size, ContentMismatch, Encoding | Check framing, exact digest or source encoding. |
| Syntax | ParseProblem describes the offending token, missing delimiter, invalid number or unclosed string. |
| Limit, Resources | Parser limits or resource checks prevented completion. |
| Binding | BindingError describes the J3 item, assignment, command, argument or registry error. |

The caller must discard results after edits, controller changes or loss
of session. The J3 subset does not predict actuator effects. Actual board
memory, watchdog latency and authenticated transport remain open.

## Checks

Run `/usr/bin/python3 tools/run_rpc_host_tests.py --case local_scenario_activation`.
The RAM-backed SDK LittleFS fixture records program and erase callbacks
and compares the full image. Tests exercise diagnostic lines, malformed
input, size boundaries, both revision fields, changes during validation,
nested requests and independent save approval. The original event handler
still runs after preview. The ESP8266 object check instantiates preview
with BearSSL and the mounted-store adapter. The ESP32 check covers only
the parser with the J2 flag disabled and enabled.
