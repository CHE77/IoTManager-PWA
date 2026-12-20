import {inspectDeviceName} from './settingsName.js';
import {catalogFields,validPageRequest} from './mqttCatalog.js';
import {bindingFields} from './mqttBindings.js';

// G4 inner messages. A trusted channel must authenticate both the exact topic
// and the bytes. Never pass these plaintext messages to mqtt.publish().
const headerSize = 38;
const maxJsonBytes = 223;
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
const encoder = new TextEncoder();

function settingsFields(data) {
  if (inspectDeviceName(data?.name).issue) return null;
  const safe = {name: data.name};
  if (Object.hasOwn(data, 'timezone')) {
    if (!Number.isInteger(data.timezone) || data.timezone < -12 || data.timezone > 14) return null;
    safe.timezone = data.timezone;
  }
  return safe;
}

function indexFields(data) {
  const {generation,items,widgets,config,layout,scenario} = data;
  if (!Number.isInteger(generation) || generation < 1 || generation > 0xffffffff) return null;
  const sizes = [items,widgets,config,layout,scenario];
  if (sizes.some((n,i) => !Number.isInteger(n) || n < (i===4 ? 0 : 2) || n > 524288) ||
      sizes.reduce((a,b) => a+b,0) > 2097152) return null;
  return {generation,items,widgets,config,layout,scenario};
}

async function projection(bytes,document,request) {
  const json = bytes.subarray(headerSize);
  const text = decoder.decode(json);
  const data = JSON.parse(text);
  const safe = document==='bindings' ? bindingFields(data,request) :
    document==='catalog' ? catalogFields(data,request) :
    document==='configIndex' ? indexFields(data) : settingsFields(data);
  // All projections emit compact JSON in exact field order. Reject duplicate
  // keys, extra fields, alternate spellings and trailing data.
  if (!safe || JSON.stringify(safe) !== text) return null;
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', json));
  if (!digest.every((v, i) => bytes[6 + i] === v)) return null;
  const revision = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  return Object.freeze({...safe, length: json.length, revision});
}

// The authority returns the same immutable object only while this verified
// grant, profile, device and connection are current. It owns expiry and the
// session-wide sequence allocator. A new login always gets a new identity.
export function createSettingsSafeReader(currentSession) {
  return createReader(currentSession,'settingsSafe',1);
}

export function createConfigIndexReader(currentSession) {
  return createReader(currentSession,'configIndex',2);
}

export function createCatalogReader(currentSession) {
  return createReader(currentSession,'catalog',3);
}

export function createBindingsReader(currentSession) {
  return createReader(currentSession,'bindings',4);
}

function createReader(currentSession,document,operation) {
  if (typeof currentSession !== 'function') return null;
  const session = currentSession();
  if (!session || typeof session !== 'object' || !Object.isFrozen(session)) return null;
  const {root, principal} = session;
  if (typeof root !== 'string' || !/^\/[A-Za-z0-9_-]{1,100}\/[A-Za-z0-9_-]{1,100}$/.test(root) ||
      typeof principal !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(principal)) return null;
  if ((session.document === undefined ? 'settingsSafe' : session.document) !== document) return null;
  const base = root + '/rpc/v1/' + principal + '/' + document + '/';
  const replyTopic = base + 'reply';
  if (replyTopic.length > 160) return null;
  let last = 0;
  let pending = null;
  let closed = false;

  function close() {
    closed = true;
    pending = null;
  }
  function active() {
    if (!closed && currentSession() !== session) close();
    return !closed;
  }
  function begin(sequence,page,generation) {
    if (!active() || pending || !Number.isInteger(sequence) ||
        sequence <= last || sequence > 0xffffffff) return null;
    const paged = document==='catalog' || document==='bindings';
    if (paged ? !validPageRequest(page,generation) : page!==undefined || generation!==undefined) return null;
    const bytes = new Uint8Array(paged ? 12 : 6);
    bytes.set([1,operation]);
    const view = new DataView(bytes.buffer);
    view.setUint32(2, sequence, false);
    if (paged) {
      view.setUint32(6,generation,false);
      view.setUint16(10,page,false);
    }
    last = sequence;
    pending = {sequence,page,generation,verifying:false};
    return {topic: base + 'get', bytes};
  }
  async function accept(frame) {
    // Transport evidence comes from the adapter, never from the decoded JSON.
    if (!active() || !pending || pending.verifying || frame?.session !== session ||
        frame.verified !== true || frame.topic !== replyTopic || frame.retain !== false ||
        frame.dup !== false || frame.qos !== 0) return null;
    const input = frame.bytes;
    if (!(input instanceof Uint8Array) || input.length <= headerSize ||
        input.length > headerSize + (document==='configIndex' ? 128 : maxJsonBytes)) return null;
    const bytes = new Uint8Array(input);
    if (bytes[0] !== 1 || bytes[1] !== (0x80 | operation) ||
        new DataView(bytes.buffer).getUint32(2, false) !== pending.sequence) return null;
    const ticket = pending;
    ticket.verifying = true;
    try {
      const result = await projection(bytes,document,ticket);
      return active() && pending === ticket ? result : null;
    } catch {
      return null;
    } finally {
      if (pending === ticket) pending = null;
    }
  }
  return Object.freeze({replyTopic, begin, accept, cancel() { pending = null; }, close});
}
