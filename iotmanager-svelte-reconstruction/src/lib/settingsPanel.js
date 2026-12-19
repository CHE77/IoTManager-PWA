// Never populate settings from /info, saved profiles or heartbeat previews.
export function settingsBlock(state, disabled) {
  if (state === 'broker_lost' || state === 'offline') return 'offline';
  if (state === 'suspect' || state === 'stale') return 'stale';
  if (state !== 'observed') return 'waiting';
  return disabled ? 'disabled' : null;
}

export function utcOffset(value) {
  if (!Number.isInteger(value) || value < -12 || value > 14) return 'Не указан';
  return 'UTC' + (value < 0 ? '−' : '+') + String(Math.abs(value)).padStart(2, '0') + ':00';
}

// One panel owns one dedicated transport, scoped to the profile connection
// by object identity and to the device by the exact root.
export function createSettingsPanel(publish, now = () => performance.now()) {
  let owner = null;
  let selection = null;
  function release() {
    const old = owner;
    owner = null;
    if (old) {
      clearTimeout(old.timer);
      old.transport.close();
    }
  }
  function clear(status) {
    release();
    publish({status});
  }
  function active(ticket) {
    if (!ticket || owner !== ticket) return false;
    if (now() >= ticket.transport.expiresAt) {
      clear('expired');
      return false;
    }
    return true;
  }
  function select(scope, root, block, transport) {
    if (selection && selection.scope === scope && selection.root === root &&
        selection.block === block && selection.transport === transport) return;
    selection = {scope, root, block, transport};
    release();
    if (block || !transport || !scope || transport.scope !== scope || !root || transport.root !== root) {
      transport?.close();
      publish({status: block || 'denied'});
      return;
    }
    const remaining = transport.expiresAt - now();
    if (!Number.isFinite(transport.expiresAt) || remaining <= 0 || remaining > 60000) {
      transport.close();
      publish({status: 'expired'});
      return;
    }
    const ticket = {transport, ready: false, loading: false, sequence: 0};
    owner = ticket;
    publish({status: 'connecting'});
    ticket.timer = setTimeout(() => { if (owner === ticket) clear('expired'); }, remaining);
    transport.ended.then(() => {
      if (owner === ticket) clear(ticket.ready ? 'closed' : 'denied');
    });
    transport.ready.then(ok => {
      if (!active(ticket)) return;
      if (!ok) return clear('denied');
      ticket.ready = true;
      publish({status: 'ready'});
    });
  }
  async function read() {
    const ticket = owner;
    if (!ticket?.ready || ticket.loading || !active(ticket)) return;
    ticket.loading = true;
    publish({status: 'loading'});
    let snapshot;
    try {
      snapshot = await ticket.transport.read(++ticket.sequence);
    } catch {
      // Suppress transport details. A failed refresh discards the previous data.
    }
    if (!active(ticket)) return;
    ticket.loading = false;
    if (!snapshot) return publish({status: 'failed'});
    const {name, timezone, length, revision} = snapshot;
    publish({status: 'loaded', name, timezone, length, revision, received: Date.now()});
  }
  return {select, read, recheck: () => active(owner), destroy() { selection = null; release(); }};
}
