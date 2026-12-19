// Invoked only by the firmware lab runner in its disposable working directory.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import tls from 'node:tls';
import mqtt from 'mqtt';
import {attachSettingsTransport} from '../src/lib/mqttSettingsTransport.js';
import {createSettingsPanel} from '../src/lib/settingsPanel.js';

const [tcp, ws] = process.argv.slice(2).map(Number);
for (const port of [tcp, ws]) assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const root = '/' + 'x'.repeat(100) + '/' + 'y'.repeat(23);
const replyTopic = root + '/rpc/v1/reader_1/settingsSafe/reply';
const host = '127.0.0.1';
const ca = readFileSync('ca.crt');
function credentials(name) {
  return {ca, cert: readFileSync(name + '.crt'), key: readFileSync(name + '.key'),
    rejectUnauthorized: true, servername: 'localhost'};
}

async function connect(name) {
  const client = mqtt.connect('wss://' + host + ':' + ws + '/mqtt', {
    ...credentials(name), wsOptions: {servername: 'localhost'}, protocolVersion: 5,
    clientId: 'fixture-' + name, clean: true, reconnectPeriod: 0,
    queueQoSZero: false, connectTimeout: 4000
  });
  const [ack] = await once(client, 'connect');
  assert.equal(ack.sessionPresent, false);
  assert.equal(ack.properties?.retainAvailable, false);
  return {client, ack};
}

// Public synthetic material only. There is no key exchange in this lab.
async function identity(epoch) {
  const range = start => Uint8Array.from({length: 32}, (_, i) => i + start);
  const master = await crypto.subtle.importKey('raw', range(0), 'HKDF', false, ['deriveKey']);
  const derive = (direction, usage) => crypto.subtle.deriveKey({
    name: 'HKDF', hash: 'SHA-256', salt: range(32 + epoch),
    info: new TextEncoder().encode('IoTM RPC v1 session ' + direction + ' AES-256-GCM')
  }, master, {name: 'AES-GCM', length: 256}, false, [usage]);
  return Object.freeze({root, scope: Object.freeze({epoch}), expiresAt: performance.now()+60000,
    principal: 'reader_1', context: Uint8Array.of(0,0,0,0,0,0,0,epoch),
    sendKey: await derive('c2d', 'encrypt'), receiveKey: await derive('d2c', 'decrypt')});
}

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
