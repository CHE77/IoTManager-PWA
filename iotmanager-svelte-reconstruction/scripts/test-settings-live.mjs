// Drive the same isolated HTTP origins and owner pipe as the browser UI.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {Readable} from 'node:stream';
import {createLabReader} from '../lab/settingsReader.js';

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
  }
  const records = [];
  async function send(path,options) {
    const response = await fetch(reader+path,{
      ...options,headers:{...options.headers,Origin:reader}
    });
    const bytes = new Uint8Array(await response.clone().arrayBuffer());
    records.push([path, options.body?.length ?? 0, response.status,
      response.headers.get('content-type'), bytes.length,
      bytes.length >= 4 ? new DataView(bytes.buffer).getUint32(0,false) : 0]);
    return response;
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
    await post(reader,'reserve',epoch,409);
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
    await post(owner,'reserve',2,403);
    await post(reader,'read',2,400);
    const openReader = () => createLabReader(Object.freeze({epoch:2}),performance.now()+60000,send);
    const firstTab = openReader();
    assert.ok(await firstTab.ready);
    const first = await firstTab.read();
    assert.equal(first.name,'Теплица');
    assert.equal(first.timezone,2);
    assert.match(first.revision,/^[a-f0-9]{64}$/);
    assert.deepEqual(Object.keys(first).sort(),['length','name','revision','timezone']);
    // Independent browser instances use the same connection-wide sequence.
    const otherTab = openReader();
    assert.ok(await otherTab.ready);
    assert.deepEqual(await otherTab.read(),first);
    firstTab.close();
    assert.equal(await firstTab.read(),null);
    const binary = 'application/octet-stream';
    assert.deepEqual(records,[
      ['/reserve/2',0,200,binary,4,1], ['/read/2',26,200,binary,96,1],
      ['/reserve/2',0,200,binary,4,2], ['/read/2',26,200,binary,96,2]
    ]);
    await post(owner,'revoke',2,204);
    await both('closing');
    await both('revoked');
    assert.equal(await otherTab.read(),null);
    otherTab.close();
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
    console.log('G11 passed: isolated origins, consent, denial, two binary broker reads, stale action, revoke, idle expiry and owner disconnect');
  } finally {
    control.close();
    display.close();
  }
}
