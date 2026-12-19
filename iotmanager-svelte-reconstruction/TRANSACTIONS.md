# Web Lab transaction protocol v1 (experimental)

WebSocket text commands `command|JSON`, reply binary `txresp|0012|JSON`. Errors retain `/laberror|...`. UUIDs generated on the client. This protocol is implemented only by Web Lab 0.6; no ESP firmware or MQTT implementation is shipped.

| Command | Request | Response |
|---|---|---|
| /txinfo | empty | revision, undo (latest rollbackable transaction ID or null) |
| /txprepare | id, baseline (config, scenario, items, widgets, identity), expectedLayout, optional expectedRevision, config, layout, scenario | id, state: prepared, revision |
| /txcommit | id | id, state: committed, revision, digest, rollback |
| /txstatus | id | committed receipt or state: unknown |
| /txabort | id | aborted or existing receipt |
| /txundo | id, undo, revision | new committed receipt |

Preparation is in memory and connection-scoped, expires after 60 seconds. Commit requires unchanged revision. Server computes layout and compares supplied layout; malformed content and duplicate IDs rejected. Receipt digest covers prepared request (or undo request), not a digital signature. Snapshot is authoritative; the three exports are derived. Last 64 receipts are retained. Undo covers config/layout/scenario only. HTTP reads expose committed snapshot. Legacy WS writes remain for comparison with original UI; their compatibility does not add transaction capabilities to physical ESP.

## I4 reviewed reference repairs in client.11

Rename an item in the Web Lab editor and choose **Исправить ссылки**.
Review each old and new ID, scenario line numbers and affected Loging
items. Select the groups to change and confirm the draft edit. Undo is
available until the next edit. Saving still uses the separate transaction
review and confirmation. The editor never executes a scenario.

The plan follows editor row keys. An import starts fresh associations.
A second rename starts at the last accepted replacement. Swaps, chains,
reused or reserved names and invalid scenario identifiers require manual
review. Skipped text or incomplete parsing prevents a partial repair.
Only recognized item tokens and exact Loging.logid values are changed.
Comments, strings, method names, system calls, line endings and extension
fields are preserved. Check network IDs and other module references manually.

## I3 local scenario diagnostics in client.10

In the Web Lab editor, use **Проверить сценарий** or review a changed
draft. Select a warning to focus the matching text. Edits invalidate
results. Original row keys distinguish a rename or reused ID from a
deletion. Imports reset that association. No automatic rewrite, execution,
transport, or change to the transaction payload.

The scanner follows the firmware IoTScenario expression grammar for
if/then/else, blocks, updates and calls. It skips # comments and double
quoted strings. It checks item names and method receivers, including
argument expressions. Bare calls, exit dispatch and onInit, onStart and
onWifi follow the firmware's special handling. Network items may be
created at runtime, so warnings are advisory. Review command names,
argument types, execution effects and device limits manually. Analysis
stops on a structural error, nesting beyond 96 or 40 findings. This
check does not authorize a physical write.

## I2 dashboard preview in client.9

In the Web Lab configurator, open **Предпросмотр панели** with or without
edits. Move a widget to a new page and compare **Черновик** with
**Исходная панель**. Filter by page, then close with Escape. The draft
stays in the editor. Hidden IDs are listed separately. A non-bar chart
also has a date control bound to the chart ID. Its generated address
must not collide with another item, even one without a widget.

Preview uses the same validated layout as review. It passes only display
fields and local IDs to disabled widgets, without live values, history,
commands, scenario execution, or a transport. It shows the page layout
and bindings, omitting custom styling and select options. Review still
checks for changes and the serialized transaction size separately.

## I1 reviewed drafts in client.7

Run the matching Web Lab simulator with a disposable state directory,
then the standard client preview with only the lab proxy enabled. Open
/?mode=lab#/config. The ESP-only build always selects the ESP proxy and
must not be used for a simulator test. The direct Classic screen receives
partial widget publications and has no configuration writer.

Read /txinfo before and after the configuration and layout. Keep the
revision, controller ID, prefix, two catalogs and three source documents
separate from the mutable config and scenario. No localStorage draft or
automatic submission. Review is local. It validates IDs, module and
widget availability, modifier types, Loging.logid, generated topics
including chart dates, and the 2 MiB Web Lab request limit in UTF-8.
This limit belongs to the lab WebSocket. It does not measure ESP heap
or free flash. The transaction preserves scenario text independently
of the advisory checks in I3.

Review lists additions, removals, display field changes, other parameter
counts, ordering, layout differences and scenario sizes. The optional
backup uses the original five documents, without the general settings
file. Module parameters or scripts may contain private data. Keep
downloads private. Unknown item parameters survive edits. Layout
extensions follow a unique topic with the same widget and template.
Changing the binding or deleting it discards that row's extensions.

Only explicit confirmation starts a fresh comparison and /txprepare.
The simulator checks expectedRevision as well as the baseline, original
layout and regenerated candidate. Legacy clients can still omit this
field. The new client checks the prepared revision before commit even
with an older simulator. After commit it checks the receipt revision,
config, layout and exact scenario via a second stable read. A conflict
leaves the draft available for export. A commit receipt confirms a lab
transaction and makes no claim about physical activation.

For a manual regression, open two tabs on the same simulator revision.
Rename an element, return from review and verify the draft. Download
the original backup, confirm the change, and try saving the other tab.
The second write must fail without changing the first result.

## ESP32 / MQTT next design (not implemented)

- Add authenticated, versioned capability discovery and a shared transaction engine invoked from local WS and remote MQTT; legacy devices remain read-only in this client.
- Transfer manifests and bounded chunks, with exact byte lengths and SHA-256 for each file. Avoid sending credentials or full settings over MQTT. Authorize per-device configuration topics, use TLS and non-retained commands, correlate replies with request IDs. Cap staged sizes based on actual LittleFS space and RAM. Validate module catalog, IDs, layout and scenario before activating.
- Store two configuration generations plus a durable commit marker or journal; boot must select a fully verified generation, not independently updated filenames. Account for power loss during writes, rename, activation and rollback. Do not equate Linux atomic rename with power-loss safety on ESP32.
- Bind prepare to base revision and identity; atomically verify expected revision at commit. Persist bounded idempotency receipts with committed generation; status query after reconnect; no automatic replay of uncertain commits. Validate onStart behavior and physical actuator safety before enabling real writes. Test on spare device and simulate disconnect/reboot/full flash before deployment.
