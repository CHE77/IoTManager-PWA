// Drive the same isolated HTTP origins and owner pipe as the browser UI.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {Readable} from 'node:stream';

async function events(origin) {
  const response = await fetch(origin+'/events',{signal:AbortSignal.timeout(80000)});
  assert.equal(response.status,200);
  const body = Readable.fromWeb(response.body);
  const lines = createInterface({input:body})[Symbol.asyncIterator]();
  return {
    close() { body.destroy(); },
    async expect(expected) {
      let line;
      do {
        const item = await lines.next();
        assert.ok(!item.done);
        line = item.value;
      } while (!line);
      const next = JSON.parse(line.slice(6));
      assert.equal(next.stage,expected);
      return next;
    }
  };
}

export async function check(owner,reader) {
  const control = await events(owner);
  const display = await events(reader);
  async function post(origin,action,epoch,status,from=origin) {
    const response = await fetch(origin+'/'+action+'/'+epoch,{
      method:'POST',headers:{Origin:from,'X-Lab':'settings'},signal:AbortSignal.timeout(7000)
    });
    assert.equal(response.status,status,action+' '+epoch);
    if (status === 200) return response.json();
  }
  async function both(stage) {
    const a = await control.expect(stage);
    const b = await display.expect(stage);
    assert.equal(a.epoch,b.epoch);
    return a;
  }
  async function start(epoch) {
    await post(owner,'start',epoch-1,204);
    await both('starting');
    const pending = await both('pending');
    assert.equal(pending.epoch,epoch);
    assert.ok(pending.remaining > 0 && pending.remaining <= 60000);
    await post(reader,'read',epoch,409);
  }
  async function approve(epoch) {
    await post(owner,'approve',epoch,204);
    await both('approving');
    await both('active');
    await post(owner,'approve',epoch,409);
  }
  try {
    await both('idle');
    await post(reader,'start',0,403);
    await post(owner,'start',0,403,reader);
    await start(1);
    await post(reader,'approve',1,403);
    await post(owner,'deny',1,204);
    await both('closing');
    await both('denied');
    await post(reader,'read',1,409);
    await start(2);
    await post(owner,'approve',1,409);
    await approve(2);
    await post(owner,'read',2,403);
    await post(reader,'read',1,409);
    const first = await post(reader,'read',2,200);
    assert.equal(first.name,'Теплица');
    assert.equal(first.timezone,2);
    assert.match(first.revision,/^[a-f0-9]{64}$/);
    assert.deepEqual(Object.keys(first).sort(),['length','name','revision','timezone']);
    assert.deepEqual(await post(reader,'read',2,200),first);
    await post(owner,'revoke',2,204);
    await both('closing');
    await both('revoked');
    await post(reader,'read',2,409);
    await start(3);
    await approve(3);
    const started = performance.now();
    await both('closing');
    await both('expired');
    assert.ok(performance.now() - started >= 55000);
    await post(reader,'read',3,409);
    await start(4);
    await approve(4);
    control.close();
    await display.expect('closing');
    await display.expect('closed');
    await post(reader,'read',4,409);
    console.log('G10 passed: distinct origins, consent, denial, two broker reads, stale action, revoke, idle expiry and owner disconnect');
  } finally {
    control.close();
    display.close();
  }
}
