# MQTT PWA — client.20

Run npm run build and npm run preview in iotmanager-svelte-reconstruction.
Open http://127.0.0.1:4173/?mode=mqtt-classic on that computer. For other
devices deploy dist at the root of a dedicated HTTPS origin and use WSS.
Serve sw.js and index.html with revalidation. Keep the same origin across
updates. The local preview and Vite development server are different
origins with separate browser profiles. They do not transfer credentials.

The installed app starts in direct MQTT mode. The current local ESP,
Classic and Web Lab adapters remain available in their respective modes.
The worker is registered only by the production MQTT screen. It intercepts
only the exact launch navigation and allowlisted build assets. No fallback
for arbitrary URLs, proxy paths or configuration responses. The worker
verifies asset digests on install, waits for existing windows to close,
and removes only superseded shell caches on activation. No reload during
an operation. The worker never connects to a broker or replays commands.
The separate embedded bundle has no service worker.

Saved profiles retain a display-only heartbeat preview per known device
at most once per 30 seconds. It contains receipt time, uptime and optional
heap. A separate lastName field holds the last valid name received in
a non-retained /info publication and its local receipt time. The user
alias stays separate. Both previews are local to the browser origin and
profile. Neither supplies a live status, version or capability. Forgetting
a device, deleting its profile or changing connection scope drops that
both previews. When the browser reports offline, the MQTT session closes and
a read-only view shows the selected profile's stale previews. When the
page starts or the browser comes back online, Classic reconnects only
with a previously enrolled, selected profile. The first successful manual
login with automatic connection enabled enrolls it. A transport outage
triggers retries after 2, 4, 8, 16, then 30 seconds. Manual disconnect
pauses retries for this launch. Rejected credentials remove the saved
login. A denied Classic subscription stops retrying. New connections use a
clean session and subscribe before HELLO. Control messages are never replayed.

Profile JSON contains a random record reference. IndexedDB holds the
AES-GCM ciphertext, nonce and a non-exportable Web Crypto key. Authentication
binds the record to the exact profile, endpoint, username, prefix, discovery
mode and controller ID. Code on the same origin can still use that key.
Use only on a trusted personal device and a dedicated origin. Disable
automatic login or delete the profile to remove its record.
A foregrounded connected client asks
for fresh data when the HELLO interval permits. The browser may suspend
a hidden app.

After restarting the app, a cached name is marked as coming from the
profile. A conflicting retained name appears separately until a fresh
/info arrives. Use HELLO to request an update. Changing a local alias
while firmware metadata is unavailable clears the cached name for that
device and keeps its heartbeat preview.

## Verification

Run npm test and npm run build. In a clean browser profile, open launch
online once and wait for the worker to activate. Check installability,
offline reload, read-only previews, automatic and manual reconnection, and update notice.
The local Chrome smoke test used a disposable profile, emulated network
loss, 360/768/1366 px viewports, keyboard focus and a second worker version.
A separate mock MQTT transport checked 20 reconnects, late messages and
one HELLO per connection. No real broker, device, phone installation or
production HTTPS deployment was tested.
