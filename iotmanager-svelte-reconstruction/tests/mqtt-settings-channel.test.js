import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter, once} from 'node:events';
import {createSettingsChannel} from '../src/lib/mqttSettingsChannel.js';
import {attachSettingsTransport} from '../src/lib/mqttSettingsTransport.js';

// Public offline fixtures shared with tests/host/rpc_settings_channel_test.cpp.
const sequence = 0x01020304;
const request = '010203046103b6642687a6c4fbd90e4fad4f725dc9d563fc9877';
const response = '01020304aabdbbfbed1a2263a0cdec5dfa5b09bb02a8e3836f76198b13d5f0487a4a2e251e2b56288e9402d2bc74bcf9fa070f19cda55e402f518a4c57c77c167546e98c324549cea718ad79c805e605489dd5e338b2d0b211b5';
async function fixture() {
  const range = (n, start = 0) => Uint8Array.from({length: n}, (_, i) => i + start);
  const master = await crypto.subtle.importKey('raw', range(32), 'HKDF', false, ['deriveKey']);
  function derive(direction, usage) {
    const info = new TextEncoder().encode('IoTM RPC v1 session ' + direction + ' AES-256-GCM');
    return crypto.subtle.deriveKey({name: 'HKDF', hash: 'SHA-256', salt: range(32, 32), info},
      master, {name: 'AES-GCM', length: 256}, false, [usage]);
  }
  const session = Object.freeze({
    root: '/Lab/Board-1', principal: 'reader_1', context: range(8),
    sendKey: await derive('c2d', 'encrypt'), receiveKey: await derive('d2c', 'decrypt')
  });
  const frame = {session, topic: '/Lab/Board-1/rpc/v1/reader_1/settingsSafe/reply',
    qos: 0, retain: false, dup: false, bytes: Buffer.from(response, 'hex')};
  return {session, frame};
}

const ack = {sessionPresent: false, properties: {retainAvailable: false}};
class Link extends EventEmitter {
  connected = true;
  options = {protocol: 'wss', protocolVersion: 5, clean: true, queueQoSZero: false, reconnectPeriod: 0};
  sends = 0;
  subscribe(topic, options, callback) {
    this.grant = (qos = 0) => callback(null, [{topic, qos}]);
  }
  publish(topic, bytes, options, callback) {
    this.sends++;
    this.emit('sent', {topic, bytes, options});
    callback(null);
  }
  end(force) {
    assert.equal(force, true);
    this.disconnecting = true;
    this.connected = false;
    this.emit('close');
  }
}

test('G6 dedicated clean WSS, broker retain evidence and exact subscription required', async () => {
  const {session} = await fixture();
  for (const change of [{clean: false}, {protocol: 'ws'}, {protocolVersion: 4}, {queueQoSZero: true},
    {reconnectPeriod: 1000}, {rejectUnauthorized: false}, {wsOptions: {rejectUnauthorized: false}}]) {
    const link = new Link();
    Object.assign(link.options, change);
    assert.equal(attachSettingsTransport(link, ack, () => session), null);
    assert.equal(link.listenerCount('message'), 0);
  }
  for (const invalid of [{}, {sessionPresent: false}, {...ack, sessionPresent: true},
    {sessionPresent: false, properties: {retainAvailable: true}}])
    assert.equal(attachSettingsTransport(new Link(), invalid, () => session), null);
  const link = new Link();
  const transport = attachSettingsTransport(link, ack, () => session);
  assert.equal(await transport.read(sequence), null);
  link.grant(128);
  assert.equal(await transport.ready, false);
  assert.equal(link.sends, 0);
  assert.equal(link.connected, false);
});

test('G6 publishes once after SUBACK and accepts only the verified reply', async () => {
  const {session, frame} = await fixture();
  const link = new Link();
  const transport = attachSettingsTransport(link, ack, () => session);
  link.grant();
  assert.ok(await transport.ready);
  const sent = once(link, 'sent');
  const pending = transport.read(sequence);
  assert.equal(await transport.read(sequence + 1), null);
  const [packet] = await sent;
  assert.deepEqual(packet.options, {qos: 0, retain: false});
  assert.equal(Buffer.from(packet.bytes).toString('hex'), request);
  link.emit('message', frame.topic, frame.bytes, {...frame, retain: true});
  link.emit('message', frame.topic, frame.bytes, frame);
  assert.equal((await pending).name, 'Узел');
  assert.equal(await transport.read(sequence), null);
  assert.equal(link.sends, 1);
  transport.close();
  assert.equal(link.listenerCount('message'), 0);
});

test('G6 disconnect, revocation, missing SUBACK and timeout cannot queue a read', async () => {
  for (const phase of ['close', 'offline', 'reconnect', 'revoke', 'timeout', 'no-grant']) {
    const {session} = await fixture();
    let active = session;
    const link = new Link();
    const transport = attachSettingsTransport(link, ack, () => active, 30);
    if (phase === 'no-grant') {
      assert.equal(await transport.ready, false);
      link.grant();
      assert.equal(await transport.read(sequence), null);
    } else {
      link.grant();
      assert.ok(await transport.ready);
      const read = transport.read(sequence);
      if (phase === 'revoke') active = null;
      else if (phase !== 'timeout') link.emit(phase);
      assert.equal(await read, null);
      assert.equal(await transport.read(sequence), null);
    }
    transport.close();
    assert.equal(link.sends, phase === 'timeout' ? 1 : 0);
    assert.equal(link.listenerCount('message'), 0);
  }
});

test('G5 matches the firmware vector and consumes the authenticated response once', async () => {
  const {session, frame} = await fixture();
  const channel = createSettingsChannel(() => session);
  const send = await channel.begin(sequence);
  assert.equal(send.topic, '/Lab/Board-1/rpc/v1/reader_1/settingsSafe/get');
  assert.equal(Buffer.from(send.bytes).toString('hex'), request);
  assert.equal(send.retain, false);
  assert.equal(send.qos, 0);
  assert.equal(await channel.begin(sequence + 1), null);
  const first = channel.accept(frame);
  assert.equal(await channel.accept(frame), null);
  const data = await first;
  assert.equal(data.name, 'Узел');
  assert.equal(data.timezone, 2);
  assert.equal(data.length, 32);
  assert.equal(await channel.accept(frame), null);
  assert.equal(await channel.begin(sequence), null);
  assert.equal(await channel.begin(sequence - 1), null);
  assert.ok(await channel.begin(0xffffffff));
  channel.cancel();
  assert.equal(await channel.begin(1), null);
});

test('G5 requires distinct, non-exportable directional handles and one owner', async () => {
  const {session} = await fixture();
  assert.equal(createSettingsChannel(() => { throw Error('authority unavailable'); }), null);
  const exported = await crypto.subtle.generateKey({name: 'AES-GCM', length: 256}, true, ['encrypt']);
  for (const change of [{context: new Uint8Array(7)}, {sendKey: exported},
    {receiveKey: session.sendKey}, {sendKey: null}, {root: '/wrong'}]) {
    const invalid = Object.freeze({...session, ...change});
    assert.equal(createSettingsChannel(() => invalid), null);
  }
  const channel = createSettingsChannel(() => session);
  assert.ok(channel);
  assert.equal(createSettingsChannel(() => session), null);
  channel.close();
  assert.equal(await channel.begin(1), null);
  assert.equal(createSettingsChannel(() => session), null);
});

test('G5 cancellation during encryption consumes the reserved sequence', async () => {
  const {session} = await fixture();
  const channel = createSettingsChannel(() => session);
  const stale = channel.begin(1);
  channel.cancel();
  assert.equal(await channel.begin(1), null);
  const fresh = channel.begin(2);
  assert.equal(await stale, null);
  assert.ok(await fresh);
  channel.close();
});

test('G5 requires authenticated bytes and exact trusted delivery despite asserted flags', async () => {
  const {session, frame} = await fixture();
  const channel = createSettingsChannel(() => session);
  await channel.begin(sequence);
  for (const change of [{session: Object.freeze({...session})}, {retain: true}, {dup: true},
    {qos: 1}, {retain: undefined}, {topic: frame.topic + '/'}, {bytes: frame.bytes.subarray(0, 58)},
    {bytes: new Uint8Array(282)}, {bytes: new Uint8Array(90)}]) {
    assert.equal(await channel.accept({...frame, ...change, verified: true}), null);
  }
  for (const i of [0, 4, frame.bytes.length - 1]) {
    const bytes = Buffer.from(frame.bytes);
    bytes[i] ^= 1;
    assert.equal(await channel.accept({...frame, bytes, verified: true}), null);
  }
  assert.equal((await channel.accept(frame)).name, 'Узел');
});

test('G5 revocation and cancellation during asynchronous operations discard stale results', async () => {
  for (const phase of ['encrypt', 'decrypt', 'cancel', 'logout', 'error']) {
    const {session, frame} = await fixture();
    let current = session;
    const channel = createSettingsChannel(() => {
      if (current === false) throw Error('authority unavailable');
      return current;
    });
    const sending = channel.begin(sequence);
    if (phase === 'encrypt') {
      current = null;
      assert.equal(await sending, null);
    } else {
      assert.ok(await sending);
      const receiving = channel.accept(frame);
      if (phase === 'logout') channel.close();
      if (phase === 'error') current = false;
      if (phase === 'decrypt') current = Object.freeze({...session});
      if (phase === 'cancel') {
        channel.cancel();
        assert.ok(await channel.begin(sequence + 1));
      }
      assert.equal(await receiving, null);
    }
    current = session;
    assert.equal(await channel.begin(sequence), null);
    if (phase !== 'cancel') assert.equal(await channel.begin(sequence + 1), null);
  }
});
