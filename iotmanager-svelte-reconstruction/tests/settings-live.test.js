import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createLabReader} from '../lab/settingsReader.js';
import {requestTopic,replyTopic} from '../lab/settingsRoutes.js';
import {createRelay} from '../scripts/settings-relay.mjs';

class Link extends EventEmitter {
  connected = true;
  sent = [];
  async subscribeAsync(topic,options) {
    assert.equal(topic,replyTopic);
    return [{topic,qos:options.qos}];
  }
  publish(topic,bytes,options,callback) {
    this.sent.push({topic,bytes,options});
    callback();
  }
  end() { this.connected = false; }
}

const record = (n,size) => {
  const bytes = Buffer.alloc(size);
  bytes.writeUInt32BE(n);
  return bytes;
};
const flags = {qos:0,retain:false,dup:false};

test('One sequence across readers, one exchange per reservation, exact MQTT reply',async () => {
  const client = new Link();
  const link = createRelay(client,() => true,assert.fail);
  try {
    assert.equal(link.reserve(),null);
    assert.ok(await link.ready);
    assert.equal(link.exchange(record(1,26)),null);
    assert.deepEqual(link.reserve(),record(1,4));
    assert.equal(link.reserve(),null);
    assert.equal(link.exchange(record(2,26)),null);
    assert.equal(link.exchange(record(1,25)),null);
    const bytes = record(1,26);
    const result = link.exchange(bytes);
    assert.equal(link.reserve(),null);
    assert.equal(link.exchange(bytes),null);
    assert.deepEqual(client.sent,[{topic:requestTopic,bytes,options:{qos:0,retain:false}}]);
    const reply = record(1,96);
    client.emit('message',requestTopic,reply,flags);
    client.emit('message',replyTopic,record(2,96),flags);
    for (const change of [{retain:true},{dup:true},{qos:1}])
      client.emit('message',replyTopic,reply,{...flags,...change});
    for (const length of [58,282]) client.emit('message',replyTopic,record(1,length),flags);
    assert.equal(link.reserve(),null);
    client.emit('message',replyTopic,reply,flags);
    assert.deepEqual(await result,reply);
    assert.equal(link.exchange(bytes),null);
    assert.deepEqual(link.reserve(),record(2,4));
  } finally { link.close(); }
});

test('A disconnected broker discards pending reads and releases handlers',async () => {
  const client = new Link();
  let lost = 0;
  const link = createRelay(client,() => true,() => lost++);
  assert.ok(await link.ready);
  link.reserve();
  const pending = link.exchange(record(1,26));
  client.emit('offline');
  assert.equal(await pending,null);
  assert.equal(lost,1);
  assert.equal(client.listenerCount('message'),0);
  assert.equal(link.reserve(),null);
});

const scope = Object.freeze({epoch:81});
const binary = bytes => new Response(bytes,{headers:{
  'Content-Type':'application/octet-stream','Content-Length':String(bytes.length)
}});

test('The browser ignores JSON snapshots and invalidates its channel on close',async () => {
  const calls = [];
  const reader = createLabReader(scope,performance.now()+5000,async (path,options) => {
    calls.push([path,options.body?.length]);
    if (!options.body) return binary(record(1,4));
    return Response.json({name:'Sample',timezone:2});
  });
  assert.ok(await reader.ready);
  assert.equal(await reader.read(),null);
  reader.close();
  await reader.ended;
  assert.equal(await reader.read(),null);
  assert.deepEqual(calls,[['/reserve/81',undefined],['/read/81',26]]);
});

test('Closing the tab during reservation cancels the request before publishing',async () => {
  let complete, signal, calls = 0;
  const reader = createLabReader(scope,performance.now()+5000,(_,options) => {
    calls++;
    signal = options.signal;
    return new Promise(resolve => { complete = resolve; });
  });
  assert.ok(await reader.ready);
  const pending = reader.read();
  reader.close();
  assert.ok(signal.aborted);
  complete(binary(record(1,4)));
  assert.equal(await pending,null);
  assert.equal(calls,1);
});
