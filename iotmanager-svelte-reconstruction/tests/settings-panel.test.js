import test from 'node:test';
import assert from 'node:assert/strict';
import {createSettingsPanel, settingsBlock, utcOffset} from '../src/lib/settingsPanel.js';

const root = '/Lab/A';
const snapshot = Object.freeze({name: 'Узел', timezone: 0, length: 32, revision: 'a'.repeat(64)});
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return {promise, resolve};
}
function fixture(t) {
  let view, time = 100;
  const closed = deferred();
  const calls = [];
  const scope = Object.freeze({});
  const transport = {
    scope, root, expiresAt: time + 60000, ready: Promise.resolve(true), ended: closed.promise,
    close: closed.resolve,
    read(seq) { calls.push(seq); return snapshot; }
  };
  const panel = createSettingsPanel(next => { view = next; }, () => time);
  t.after(() => panel.destroy());
  return {panel, transport, scope, calls, view: () => view, expire: () => { time = transport.expiresAt; },
    async select(block = null) {
      panel.select(scope, root, block, transport);
      await Promise.resolve();
    }};
}

test('G7 availability is separate from permission and UTC offsets preserve zero', async t => {
  for (const [state, block] of [['broker_lost','offline'], ['offline','offline'],
    ['suspect','stale'], ['stale','stale'], ['unknown','waiting'], ['observed',null]])
    assert.equal(settingsBlock(state, false), block);
  assert.equal(settingsBlock('observed', true), 'disabled');
  const f = fixture(t);
  f.panel.select(f.scope, root, null, null);
  assert.deepEqual(f.view(), {status: 'denied'});
  await f.panel.read();
  assert.deepEqual(f.calls, []);
  assert.deepEqual([-12,0,2,14,undefined,15,'2'].map(utcOffset),
    ['UTC−12:00','UTC+00:00','UTC+02:00','UTC+14:00','Не указан','Не указан','Не указан']);
});

test('G7 explicit single read, stable heartbeat and failed refresh remove old fields', async t => {
  const f = fixture(t);
  await f.select();
  assert.deepEqual(f.view(), {status: 'ready'});
  assert.deepEqual(f.calls, []);
  const initial = f.panel.read();
  assert.deepEqual(f.view(), {status: 'loading'});
  await f.panel.read();
  await initial;
  const loaded = f.view();
  assert.equal(loaded.name, snapshot.name);
  assert.equal(loaded.status, 'loaded');
  await f.select();
  assert.equal(f.view(), loaded);
  f.transport.read = async seq => { f.calls.push(seq); throw Error('private transport detail'); };
  const update = f.panel.read();
  assert.deepEqual(f.view(), {status: 'loading'});
  await update;
  assert.deepEqual(f.view(), {status: 'failed'});
  assert.deepEqual(f.calls, [1,2]);
});

test('G7 pending responses cannot cross a device, connection, role or presence change', async t => {
  for (const kind of ['profile','device','offline','disabled','stale','close','expired']) {
    const f = fixture(t);
    const late = deferred();
    f.transport.read = () => late.promise;
    await f.select();
    const pending = f.panel.read();
    if (kind === 'profile') f.panel.select({}, root, null, f.transport);
    else if (kind === 'device') f.panel.select(f.scope, '/Lab/B', null, f.transport);
    else if (kind === 'close') f.transport.close();
    else if (kind === 'expired') f.expire();
    else await f.select(kind);
    late.resolve(snapshot);
    await pending;
    const expected = {profile:'denied', device:'denied', close:'closed'}[kind] || kind;
    assert.deepEqual(f.view(), {status: expected});
  }
});

test('G7 an older completion cannot erase the new connection or restore data after unmount', async t => {
  const f = fixture(t);
  const other = fixture(t);
  const late = deferred();
  f.transport.read = () => late.promise;
  await f.select();
  const pending = f.panel.read();
  f.panel.select(other.scope, root, null, other.transport);
  await Promise.resolve();
  await f.panel.read();
  assert.equal(f.view().status, 'loaded');
  late.resolve(null);
  await pending;
  assert.equal(f.view().status, 'loaded');
  const last = deferred();
  other.transport.read = () => last.promise;
  const read = f.panel.read();
  f.panel.destroy();
  last.resolve(snapshot);
  await read;
  assert.deepEqual(f.view(), {status:'loading'});
});

test('G7 idle snapshots expire or disappear on channel close, invalid deadlines fail closed', async t => {
  for (const deadline of [undefined, NaN, Infinity, 60101, 100]) {
    const f = fixture(t);
    f.transport.expiresAt = deadline;
    await f.select();
    assert.deepEqual(f.view(), {status:'expired'});
  }
  for (const status of ['expired','closed']) {
    const f = fixture(t);
    await f.select();
    await f.panel.read();
    if (status === 'expired') { f.expire(); f.panel.recheck(); }
    else { f.transport.close(); await Promise.resolve(); }
    assert.deepEqual(f.view(), {status});
  }
});
