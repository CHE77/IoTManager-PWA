import {createSettingsChannel} from './mqttSettingsChannel.js';

// Isolated G6 adapter. Takes ownership of a dedicated, already authenticated
// MQTT.js connection and the corresponding authority. Never attach to Classic.
export function attachSettingsTransport(client, connack, currentSession, timeoutMs = 5000) {
  const options = client?.options;
  if (!client?.connected || options?.protocol !== 'wss' || options.protocolVersion !== 5 ||
      options.clean !== true || options.queueQoSZero !== false || options.reconnectPeriod !== 0 ||
      options.rejectUnauthorized === false || options.wsOptions?.rejectUnauthorized === false ||
      connack?.sessionPresent !== false || connack.properties?.retainAvailable !== false ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) return null;
  let session;
  try { session = currentSession(); } catch { return null; }
  const channel = createSettingsChannel(() => currentSession() === session ? session : null);
  if (!channel) return null;

  let subscribed = false;
  let closed = false;
  let pending = null;
  let resolveReady;
  const ready = new Promise(resolve => { resolveReady = resolve; });
  let notifyClosed;
  const ended = new Promise(resolve => { notifyClosed = resolve; });
  const {root, scope, expiresAt} = session;
  const subscribeTimer = setTimeout(close, timeoutMs);
  const events = ['close', 'offline', 'reconnect', 'error'];

  function finish(ticket, value) {
    if (ticket !== pending) return;
    pending = null;
    clearTimeout(ticket.timer);
    channel.cancel();
    ticket.resolve(value);
  }
  function close() {
    if (closed) return;
    closed = true;
    notifyClosed();
    session = null;
    currentSession = null;
    channel.close();
    clearTimeout(subscribeTimer);
    resolveReady(false);
    if (pending) finish(pending, null);
    client.removeListener('message', receive);
    for (const event of events) client.removeListener(event, close);
    if (!client.disconnecting) client.end(true);
  }
  function active() {
    if (closed) return false;
    try {
      if (client.connected && !client.disconnecting && currentSession() === session) return true;
    } catch { /* fail closed */ }
    close();
    return false;
  }
  async function receive(topic, bytes, packet) {
    const ticket = pending;
    if (!ticket?.sent || !active() || topic !== channel.replyTopic) return;
    const value = await channel.accept({session, topic, bytes,
      qos: packet?.qos, dup: packet?.dup, retain: packet?.retain});
    if (value && active()) finish(ticket, value);
  }
  async function send(ticket, sequence) {
    try {
      const frame = await channel.begin(sequence);
      if (pending !== ticket || !active()) return;
      if (!frame) return finish(ticket, null);
      ticket.sent = true;
      client.publish(frame.topic, frame.bytes, {qos: 0, retain: false}, error => {
        if (error && pending === ticket) close();
      });
    } catch {
      if (pending === ticket) close();
    }
  }
  function read(sequence) {
    if (!subscribed || pending || !active()) return Promise.resolve(null);
    return new Promise(resolve => {
      const ticket = {resolve, sent: false};
      pending = ticket;
      ticket.timer = setTimeout(() => finish(ticket, null), timeoutMs);
      void send(ticket, sequence);
    });
  }

  client.on('message', receive);
  for (const event of events) client.on(event, close);
  try {
    client.subscribe(channel.replyTopic, {qos: 0}, (error, grants) => {
      if (!active() || error || grants?.length !== 1 ||
          grants[0]?.topic !== channel.replyTopic || grants[0].qos !== 0) return close();
      clearTimeout(subscribeTimer);
      subscribed = true;
      resolveReady(true);
    });
  } catch { close(); }
  return Object.freeze({ready, read, close, ended, root, scope, expiresAt});
}
