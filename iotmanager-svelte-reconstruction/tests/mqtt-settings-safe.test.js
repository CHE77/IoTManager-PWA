import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createSettingsSafeReader} from '../src/lib/mqttSettingsSafe.js';

// Same bytes as firmware tests/host/rpc_settings_protocol_test.cpp.
const sequence = 0x01020304;
const golden = Buffer.from('018101020304cd936cb0f68068f5b63e1962ee0beeabaaebaac2cf0b22376157de073eb3c5d17b226e616d65223a22d0a3d0b7d0b5d0bb222c2274696d657a6f6e65223a327d', 'hex');
const session = Object.freeze({root: '/Lab/Board-1', principal: 'reader_1'});
const topic = '/Lab/Board-1/rpc/v1/reader_1/settingsSafe/reply';
const frame = {session, verified: true, topic, qos: 0, retain: false, dup: false, bytes: golden};
function reply(data, seq = sequence) {
  const json = Buffer.from(data);
  const header = Buffer.from([1, 0x81, 0, 0, 0, 0]);
  header.writeUInt32BE(seq, 2);
  return Buffer.concat([header, createHash('sha256').update(json).digest(), json]);
}
function ready(authority = () => session) {
  const reader = createSettingsSafeReader(authority);
  assert.ok(reader.begin(sequence));
  return reader;
}

test('G4 exact firmware request and response, UTF-8 byte length and public revision', async () => {
  const reader = createSettingsSafeReader(() => session);
  assert.equal(reader.replyTopic, topic);
  const request = reader.begin(sequence);
  assert.equal(request.topic, '/Lab/Board-1/rpc/v1/reader_1/settingsSafe/get');
  assert.equal(Buffer.from(request.bytes).toString('hex'), '010101020304');
  assert.equal(reader.begin(sequence + 1), null);
  const snapshot = await reader.accept(frame);
  assert.deepEqual(snapshot, {name: 'Узел', timezone: 2, length: 32,
    revision: 'cd936cb0f68068f5b63e1962ee0beeabaaebaac2cf0b22376157de073eb3c5d1'});
  assert.ok(Object.isFrozen(snapshot));
  assert.equal(await reader.accept(frame), null);
  assert.equal(reader.begin(sequence), null);
  assert.equal(reader.begin(sequence - 1), null);
  assert.ok(reader.begin(sequence + 1));
  assert.equal(await reader.accept(frame), null);
});

test('G4 route bounds match firmware and use the exact authenticated session', () => {
  for (const invalid of [null, {...session}, ...['', 'a/b', '+', '#', 'a b'].map(principal =>
    Object.freeze({...session, principal})), ...['Lab/Board', '/Lab//Board', '/Lab/+', '/Lab/',
    '//Board', '/Lab', '/Lab/' + 'x'.repeat(101)].map(root => Object.freeze({...session, root}))])
    assert.equal(createSettingsSafeReader(() => invalid), null);
  const root = '/' + 'x'.repeat(100) + '/' + 'y'.repeat(160 - 102 - '/rpc/v1/reader_1/settingsSafe/reply'.length);
  const max = Object.freeze({...session, root});
  const reader = createSettingsSafeReader(() => max);
  assert.equal(reader.replyTopic.length, 160);
  assert.equal(createSettingsSafeReader(() => Object.freeze({...session, root: root + 'z'})), null);
  for (const seq of [0, -1, 0x100000000, 1.1, '1', NaN]) assert.equal(reader.begin(seq), null);
  assert.equal(Buffer.from(reader.begin(0xffffffff).bytes).toString('hex'), '0101ffffffff');
  reader.cancel();
  assert.equal(reader.begin(1), null);
});

test('G4 rejects other routes, duplicate deliveries and missing evidence without stealing a request', async () => {
  const reader = ready();
  for (const difference of [{session: Object.freeze({...session})}, {verified: false}, {retain: true},
    {retain: undefined}, {dup: true}, {qos: 1}, {topic: topic + '\0'}, {topic: topic + '/extra'},
    {topic: topic.replace('Board-1', 'Board-2')}, {topic: topic.replace('reader_1', 'reader_2')},
    {bytes: golden.subarray(0, 38)}, {bytes: new Uint8Array(262)}, {bytes: golden.toString('hex')}])
    assert.equal(await reader.accept({...frame, ...difference}), null);
  for (const offset of [0, 1, 2, 5]) {
    const bytes = Buffer.from(golden);
    bytes[offset] ^= 1;
    assert.equal(await reader.accept({...frame, bytes}), null);
  }
  assert.equal((await reader.accept(frame)).name, 'Узел');
});

test('G4 rejects noncanonical, hidden, malformed and out-of-range data even with a matching digest', async () => {
  for (const json of ['{}', '{"name":"X","name":"Y"}', '{"name":"X","hidden":true}',
    '{"name":"X"} ', '{"timezone":2,"name":"X"}', '{"name":"X","timezone":-13}',
    '{"name":"X","timezone":15}', '{"name":"X","timezone":"2"}', '{"name":"X","timezone":1.5}',
    Buffer.from([0xff]), '\ufeff{"name":"X"}',
    ...['', ' leading', 'trailing ', 'x\u0000y', 'a\u0080', 'x\u202e', 'y\u2066', '\ud800',
      'я'.repeat(49)].map(name => JSON.stringify({name}))]) {
    assert.equal(await ready().accept({...frame, bytes: reply(json)}), null);
  }
  const bytes = Buffer.from(golden);
  bytes[6] ^= 1;
  assert.equal(await ready().accept({...frame, bytes}), null);
  for (const data of [{name: 'Я'.repeat(48)}, {name: '"'.repeat(96), timezone: -12},
    {name: '🌍'.repeat(24), timezone: 14}]) {
    const result = await ready().accept({...frame, bytes: reply(JSON.stringify(data))});
    assert.equal(result.name, data.name);
    assert.equal(result.timezone, data.timezone);
  }
});

test('G4 cancels in-flight verification on logout, profile changes and replacement', async () => {
  let current = session;
  const reader = ready(() => current);
  const stale = reader.accept(frame);
  current = Object.freeze({...session});
  assert.equal(await stale, null);
  current = session;
  assert.equal(reader.begin(sequence + 1), null);
  const next = ready();
  const first = next.accept(frame);
  assert.equal(await next.accept(frame), null);
  next.cancel();
  assert.ok(next.begin(sequence + 1));
  assert.equal(await first, null);
  const bytes = reply('{"name":"next"}', sequence + 1);
  const accepted = next.accept({...frame, bytes});
  bytes.fill(0);
  assert.equal((await accepted).name, 'next');
  next.close();
  assert.equal(next.begin(sequence + 2), null);
});
