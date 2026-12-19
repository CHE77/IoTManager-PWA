// Invoked only by the firmware lab runner in its disposable working directory.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import mqtt from 'mqtt';
const [tcp, ws] = process.argv.slice(2,4).map(Number);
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

export {tcp, root, replyTopic, host, credentials, connect, identity};
