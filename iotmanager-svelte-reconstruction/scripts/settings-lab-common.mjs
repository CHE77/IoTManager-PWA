// Invoked only by the firmware lab runner in its disposable working directory.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import mqtt from 'mqtt';
const [tcp, ws] = process.argv.slice(2,4).map(Number);
for (const port of [tcp, ws]) assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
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

export {tcp, host, credentials, connect};
