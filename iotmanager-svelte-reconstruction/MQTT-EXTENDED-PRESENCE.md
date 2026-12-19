# MQTT Extended presence (client 0.15.1)
Firmware branch feature/mqtt-extended, commit 9d8b56a5f5be185d31ddca75034f2d04e1ee0a0f. Client base v0.14.7 (c2f9580).

- Metadata: retained /info, protocol 1; name from firmware overrides local alias. Metadata never proves liveness. No name write yet.
- Heartbeat: non-retained /heartbeat, session (non-cryptographic), seq, uptime, optional heap. Reject malformed or retained heartbeat; ignore duplicate/backward sequence within a session. 35 s suspect (control blocked); 50 s stale (values cleared). LWT offline takes precedence over live legacy status for a heartbeat device. Session change/recovery invalidates previous values and schedules HELLO. No automatic command retry.
- Optional read-only subscriptions are separate from mandatory Classic subscriptions. Classic fallback retains 60 s global HELLO. All-known-heartbeat fleets stop periodic HELLO; initial/manual HELLO, recovery and mixed fleet HELLO remain. New silent legacy devices require manual discovery in heartbeat-only fleet. Manual HELLO reloads history. No completeness guarantee; if recovery HELLO does not yield fresh widget values use manual HELLO. Browser timers can be throttled.
- Broker ACL must explicitly allow /<prefix>/<id>/info and /<prefix>/<id>/heartbeat for each authorized controller; no additional write permissions. Existing Classic topics remain unchanged. No RPC/remote rename implemented.
- Tests: 186 node tests passed (174 previous + 12 presence tests). Full Vite build and real hardware checks pending.

## 0.15.2-alpha.1 — device details
The selected device panel displays allowlisted metadata (`extendedVersion`, `gitRevision`, platform, firmware, build, capabilities) and the last heartbeat's heap/uptime. Retained metadata is informational, not proof of availability. Local aliases remain editable only when firmware name is unavailable. Firmware 0.15.2-alpha.1 publishes changed active names on the next heartbeat cycle without requiring HELLO. Remote name writes are deliberately not enabled until authenticated management and durable storage are implemented. No ACL changes are required for this read-only client.

## 0.15.2-beta.1-pre.1
The device panel displays the explicit disabled management capability. No extra subscriptions, key handling, remote rename, or new broker permissions. The retained capability is informational and never grants access.

## 0.15.2-beta.1-client.2
Compatible with firmware pre.9. The device panel distinguishes retained metadata, a new publication on the current MQTT connection, and metadata from a previous connection. A retained packet cannot overwrite a live info packet in the same connection. `rpc-key-proof` is recognized as an advertisement, not as proof or administrative authorization. No new MQTT publication, configuration write, key storage or access policy is introduced. For a rename synchronization check, keep the client connected and save a different name in the local firmware UI. Check the same ID, new name and new `/info` receipt time; firmware serial commit and reboot persistence are separate evidence.

## 0.15.2-beta.1-client.3 — C1
The Classic decoder now accepts the optional build suffix in an Extended
version such as `0.15.2-beta.1-pre.9+testing.1`. The previous filter dropped this
field at the plus sign. The 48-character limit remains. A missing or
invalid value clears the displayed version on the next accepted info
packet. Firmware and Git revision are independent. The firmware does
not currently send a separate web version in this packet. The panel
uses plain text and preserves the existing source and freshness labels.

## 0.15.2-beta.1-client.6 — H4 name continuity

The normal MQTT app saves only the validated name and local receipt time
from a fresh /info in an existing profile. Keep this label separate from
the legacy alias and heartbeat. Apply the firmware's 96-byte UTF-8 rules.
Preserve internal spaces and display names as isolated text. A change
updates immediately. Identical observations within 30 seconds skip the
storage write. Ignore older observations from a stale tab. The controller
ID, MQTT topics, heartbeat and control state are independent of the name.

Protocol 1 has no ordering field for names. When a retained name differs
from a saved live observation, show both and keep the profile label until
the next non-retained publication. Retained data alone can supply an
initial display name but never populates lastName. Only the ordinary
HELLO is needed to refresh /info on supported firmware. This display
logic has no access to the rename lab, settings snapshots or receipts.

To check with a synthetic broker, save a discovery profile with two IDs.
Select the second one, publish a fresh /info and change only its name.
Disconnect, change the retained name and reconnect. Verify selection,
both displayed names, then resolution after a fresh publication. Reload
offline and check the saved ID, name and independent heartbeat time.
Changing the prefix must hide the previous fleet. Reverting to a local
alias should preserve heartbeat history. No automated command replay.
