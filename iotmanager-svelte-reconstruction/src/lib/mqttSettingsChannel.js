import {createSettingsSafeReader,createConfigIndexReader,createCatalogReader,createBindingsReader} from './mqttSettingsSafe.js';

// G5 record adapter for an independently authenticated, short-lived session.
// Each direction has one dedicated, non-extractable AES-GCM key per session.
const used = new WeakSet();
const encoder = new TextEncoder();
const overhead = 4 + 16;

function usable(key, usage) {
  return typeof CryptoKey !== 'undefined' && key instanceof CryptoKey &&
    key.type === 'secret' && !key.extractable && key.algorithm.name === 'AES-GCM' &&
    key.algorithm.length === 256 && key.usages.length === 1 &&
    key.usages[0] === usage && !used.has(key);
}

function parameters(context, sequence, topic) {
  const iv = new Uint8Array(12);
  iv.set(context);
  new DataView(iv.buffer).setUint32(8, sequence, false);
  return {name: 'AES-GCM', iv, additionalData: encoder.encode(topic), tagLength: 128};
}

// currentSession is a trusted authority, never a broker payload. It must
// revoke the identity on expiry, profile/connection changes and logout.
export function createSettingsChannel(currentSession) {
  if (typeof currentSession !== 'function' || !globalThis.crypto?.subtle) return null;
  let peer;
  try {
    peer = currentSession();
  } catch {
    return null;
  }
  if (!peer || !Object.isFrozen(peer) || !usable(peer.sendKey, 'encrypt') ||
      !usable(peer.receiveKey, 'decrypt') || !(peer.context instanceof Uint8Array) ||
      peer.context.length !== 8) return null;
  const context = new Uint8Array(peer.context);
  const identity = Object.freeze({root: peer.root, principal: peer.principal, document:peer.document});
  const index = identity.document === 'configIndex';
  let pending = null;
  let reader = null;
  function close() {
    pending = null;
    peer = null;
    currentSession = null;
    reader?.close();
    context.fill(0);
  }
  function active() {
    if (!peer) return false;
    try {
      if (currentSession() !== peer) close();
    } catch {
      close();
    }
    return peer !== null;
  }
  const createReader = identity.document==='bindings' ? createBindingsReader :
    identity.document==='catalog' ? createCatalogReader :
    index ? createConfigIndexReader : createSettingsSafeReader;
  reader = createReader(() => active() ? identity : null);
  if (!reader || !peer) return null;
  used.add(peer.sendKey);
  used.add(peer.receiveKey);

  function cancel() {
    pending = null;
    reader.cancel();
  }
  async function begin(sequence,page,generation) {
    if (!active() || pending) return null;
    const request = reader.begin(sequence,page,generation);
    if (!request) return null;
    // Reserve the sequence before yielding to Web Crypto, even on failure.
    const ticket = {sequence, waiting: false};
    pending = ticket;
    try {
      const encrypted = await crypto.subtle.encrypt(parameters(context, sequence, request.topic),
        peer.sendKey, request.bytes);
      if (!active() || pending !== ticket) return null;
      const bytes = new Uint8Array(4 + encrypted.byteLength);
      bytes.set(request.bytes.subarray(2, 6));
      bytes.set(new Uint8Array(encrypted), 4);
      ticket.waiting = true;
      return {topic: request.topic, bytes, qos: 0, retain: false};
    } catch {
      if (pending === ticket) cancel();
      return null;
    } finally {
      request.bytes.fill(0);
    }
  }

  async function accept(frame) {
    if (!active() || !pending?.waiting || frame?.session !== peer ||
        frame.topic !== reader.replyTopic || frame.retain !== false ||
        frame.dup !== false || frame.qos !== 0) return null;
    const input = frame.bytes;
    if (!(input instanceof Uint8Array) || input.length <= 38 + overhead ||
        input.length > (index ? 166 : 261) + overhead) return null;
    const bytes = new Uint8Array(input);
    const ticket = pending;
    if (new DataView(bytes.buffer).getUint32(0, false) !== ticket.sequence) return null;
    ticket.waiting = false;
    let plain;
    try {
      plain = new Uint8Array(await crypto.subtle.decrypt(
        parameters(context, ticket.sequence, reader.replyTopic), peer.receiveKey, bytes.subarray(4)));
      if (!active() || pending !== ticket ||
          new DataView(plain.buffer).getUint32(2, false) !== ticket.sequence) return null;
      const result = await reader.accept({session: identity, topic: reader.replyTopic,
        verified: true, retain: false, dup: false, qos: 0, bytes: plain});
      return active() && pending === ticket ? result : null;
    } catch {
      return null;
    } finally {
      plain?.fill(0);
      if (pending === ticket) {
        if (plain) cancel();
        else ticket.waiting = true; // unauthenticated data cannot consume a read
      }
    }
  }
  return Object.freeze({replyTopic: reader.replyTopic, begin, accept, cancel, close});
}
