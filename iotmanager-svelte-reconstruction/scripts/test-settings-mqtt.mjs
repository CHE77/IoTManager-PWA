// Invoked only by the firmware lab runner in its disposable working directory.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import tls from 'node:tls';
import {attachSettingsTransport} from '../src/lib/mqttSettingsTransport.js';
import {createSettingsPanel} from '../src/lib/settingsPanel.js';

import {root, replyTopic} from '../lab/settingsRoutes.js';
import {identity} from '../lab/settingsFixture.js';
import {tcp, host, credentials, connect} from './settings-lab-common.mjs';

async function round(epoch) {
  const socket = tls.connect({host, port: tcp, ...credentials('device')});
  await once(socket, 'secureConnect');
  assert.ok(socket.authorized);
  // Forward raw bytes only. PubSubClient in the child handles all MQTT framing.
  const device = spawn('./device', [String(epoch)]);
  const done = once(device, 'exit');
  const ready = once(device.stderr, 'data');
  socket.pipe(device.stdin);
  device.stdout.pipe(socket);
  let transport, client;
  let view;
  const panel = createSettingsPanel(value => { view = value; });
  try {
    assert.equal((await ready)[0].toString().trim(), 'READY');
    const reader = await connect('reader');
    client = reader.client;
    const session = await identity(epoch);
    const sizes = [];
    client.on('message', (topic, bytes) => {
      assert.equal(topic, replyTopic);
      sizes.push(bytes.length);
    });
    transport = attachSettingsTransport(client, reader.ack, () => session);
    assert.ok(transport);
    panel.select(session.scope, root, null, transport);
    assert.ok(await transport.ready);
    assert.equal(view.status, 'ready');
    for (let i = 0; i < 2; i++) {
      const reading = panel.read();
      assert.deepEqual(view, {status: 'loading'});
      await reading;
      assert.equal(view.status, 'loaded');
      assert.equal(view.name, '"'.repeat(96));
      assert.equal(view.timezone, -12);
      assert.equal(view.length, 218);
      assert.match(view.revision, /^[a-f0-9]{64}$/);
    }
    assert.deepEqual(sizes, [276, 276]);
    assert.equal((await done)[0], 0);
    const pending = panel.read();
    const disconnected = once(client, 'close');
    client.end(true);
    await disconnected;
    await pending;
    assert.deepEqual(view, {status: 'closed'});
    assert.equal(await transport.read(4), null);
    assert.equal(client.listenerCount('message'), 1); // only the test counter
  } finally {
    panel.destroy();
    transport?.close();
    if (client && !client.disconnecting) client.end(true);
    if (device.exitCode === null) device.kill();
    socket.destroy();
  }
}

const {client: observer} = await connect('observer');
try {
  const observed = [];
  observer.on('message', topic => observed.push(topic));
  await observer.subscribeAsync([replyTopic, '/fixture/health'], {qos: 0});
  for (let epoch = 1; epoch <= 21; epoch++) await round(epoch);
  const heartbeat = once(observer, 'message');
  await observer.publishAsync('/fixture/health', 'ok', {qos: 0, retain: false});
  await heartbeat;
  assert.deepEqual(observed, ['/fixture/health']);
  console.log('G6 passed: 42 reads, 20 reconnects, 276-byte records, WSS/TLS, ACL isolation, retain disabled');
} finally {
  await observer.endAsync(true);
}
