// G11 loopback only. No record keys or settings parser. The connection
// comes from the dedicated mTLS lab reader. Never accept a route from HTTP.
import {labRoutes} from '../lab/settingsRoutes.js';

export function createRelay(client, current, disconnected, mode) {
  const {requestTopic,replyTopic,limit,requestSize} = labRoutes(mode);
  let closed = false;
  let subscribed = false;
  let sequence = 0;
  let reservedUntil = 0;
  let pending = null;
  const events = ['close','offline','reconnect','error'];
  const timer = setTimeout(lost,5000);

  function active() {
    return !closed && subscribed && client.connected && !client.disconnecting && current();
  }
  function finish(value) {
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.resolve(value);
    pending = null;
  }
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    finish(null);
    client.off('message',receive);
    for (const event of events) client.off(event,lost);
    if (!client.disconnecting) client.end(true);
  }
  function lost() {
    if (closed) return;
    close();
    disconnected();
  }
  function receive(topic,bytes,packet) {
    if (!pending || !active() || topic !== replyTopic || packet?.retain !== false ||
        packet.dup !== false || packet.qos !== 0 || !Buffer.isBuffer(bytes) ||
        bytes.length < 59 || bytes.length > limit || bytes.readUInt32BE() !== sequence) return;
    finish(bytes);
  }
  // A reservation is consumed once. Lost requests leave gaps, including
  // across tabs and reloads. Never reset the counter on the same connection.
  function reserve() {
    if (!active() || pending || performance.now() < reservedUntil || sequence >= 0xffffffff) return null;
    reservedUntil = performance.now() + 3000;
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32BE(++sequence);
    return bytes;
  }
  function exchange(bytes) {
    if (!active() || pending || performance.now() >= reservedUntil ||
        bytes.length !== requestSize || bytes.readUInt32BE() !== sequence) return null;
    reservedUntil = 0;
    return new Promise(resolve => {
      const ticket = {resolve,timer:setTimeout(() => finish(null),5000)};
      pending = ticket;
      try {
        client.publish(requestTopic,bytes,{qos:0,retain:false},error => {
          if (error && pending === ticket) lost();
        });
      } catch { lost(); }
    });
  }

  for (const event of events) client.on(event,lost);
  client.on('message',receive);
  const ready = client.subscribeAsync(replyTopic,{qos:0}).then(grants => {
    clearTimeout(timer);
    if (closed || grants?.length !== 1 || grants[0].topic !== replyTopic ||
        grants[0].qos !== 0) return false;
    subscribed = true;
    return true;
  });
  return {ready, reserve, exchange, close};
}
