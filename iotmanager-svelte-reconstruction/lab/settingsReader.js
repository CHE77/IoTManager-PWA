import {createSettingsChannel} from '../src/lib/mqttSettingsChannel.js';
import {readCatalog} from '../src/lib/mqttCatalog.js';
import {readBindings} from '../src/lib/mqttBindings.js';
import {identity} from './settingsFixture.js';
import {root, labRoutes} from './settingsRoutes.js';

// Test-only bridge. Only the browser handles the G4 document. The local
// relay assigns a fresh counter and carries bounded G5 binary records.
export function createLabReader(scope, expiresAt, send = fetch) {
  const {mode='settingsSafe'} = scope;
  const {requestTopic,replyTopic,limit,requestSize} = labRoutes(mode);
  const controller = new AbortController();
  let session = null;
  let channel = null;
  let busy = false;
  let end;
  const ended = new Promise(resolve => { end = resolve; });
  const active = () => !controller.signal.aborted && performance.now() < expiresAt;
  function close() {
    controller.abort();
    channel?.close();
    channel = session = null;
    end();
  }
  const ready = identity(scope.epoch,mode).then(peer => {
    if (!active()) return false;
    session = peer;
    channel = createSettingsChannel(() => active() ? session : null);
    return !!channel;
  }).catch(() => false);

  async function binary(action,body) {
    const headers = {'X-Lab':'settings'};
    if (body) headers['Content-Type'] = 'application/octet-stream';
    const response = await send('/'+action+'/'+scope.epoch,{
      method:'POST', headers, body, cache:'no-store', credentials:'omit',
      signal:controller.signal, redirect:'error'
    });
    const size = Number(response.headers.get('content-length'));
    if (!active() || response.status !== 200 ||
        response.headers.get('content-type') !== 'application/octet-stream' ||
        !Number.isInteger(size) || (body ? size < 59 || size > limit : size !== 4)) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return active() && bytes.length === size ? bytes : null;
  }
  async function exchange(page,generation) {
    if (!active()) return null;
    const counter = await binary('reserve');
    if (!counter || !active()) return null;
    const frame = await channel.begin(new DataView(counter.buffer).getUint32(0,false),page,generation);
    if (!frame || !active() || frame.topic !== requestTopic || frame.bytes.length !== requestSize) return null;
    const bytes = await binary('read',frame.bytes);
    if (!bytes || !active()) return null;
    const result = await channel.accept({session,topic:replyTopic,bytes,
      qos:0,retain:false,dup:false});
    return active() ? result : null;
  }
  async function read() {
    if (!active() || !channel || busy) return null;
    busy = true;
    try {
      const result = mode==='bindings' ? await readBindings(exchange,active) :
        mode==='catalog' ? await readCatalog(exchange,active) : await exchange();
      return active() ? result : null;
    } catch {
      return null;
    } finally {
      channel?.cancel();
      busy = false;
    }
  }
  return {scope, root, expiresAt, ended, ready, read, close};
}
