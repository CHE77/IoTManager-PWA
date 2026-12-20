// Drive the same isolated HTTP origins and owner pipe as the browser UI.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {Readable} from 'node:stream';
import {createLabReader} from '../lab/settingsReader.js';
import {ownerCommand} from '../lab/ownerName.js';

export async function events(origin) {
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
  async function local(action,epoch,body) {
    const headers = {Origin:owner,'X-Lab':'settings'};
    if (body) headers['Content-Type']='application/octet-stream';
    const reply = await fetch(owner+'/'+action+'/'+epoch,{
      method:'POST',headers,body,signal:AbortSignal.timeout(5000)
    });
    assert.equal(reply.status,200);
    return reply.json();
  }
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
    await post(owner,'snapshot',epoch,409);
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
    await post(owner,'approve-index',2,409);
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
    await post(reader,'snapshot',2,403);
    await post(reader,'rename',2,403);
    const original = await local('snapshot',2);
    assert.deepEqual(original,{name:first.name,revision:1,status:'CURRENT'});
    const id = '1'.repeat(32);
    const change = {after:'Сад 🌱',revision:original.revision};
    const cmd = ownerCommand(id,change);
    assert.deepEqual(await local('rename',2,cmd),{name:change.after,revision:2,status:'APPLIED'});
    assert.equal((await display.expect('active')).changed,true);
    assert.equal((await local('rename',2,cmd)).status,'CONFIRMED');
    const stale = ownerCommand('2'.repeat(32),{...change,after:'Другая вкладка'});
    assert.equal((await local('rename',2,stale)).status,'CONFLICT');
    const updated = await otherTab.read();
    assert.equal(updated.name,change.after);
    assert.equal(updated.timezone,first.timezone);
    assert.notEqual(updated.revision,first.revision);
    await post(owner,'revoke',2,204);
    await both('closing');
    await both('revoked');
    assert.equal(await otherTab.read(),null);
    otherTab.close();
    await post(reader,'read',2,409);
    await start(3);
    await approve(3);
    assert.deepEqual(await local('receipt',3,ownerCommand(id)),{
      name:change.after,revision:2,status:'CONFIRMED'
    });
    assert.equal((await local('rename',3,cmd)).status,'CONFIRMED');
    const started = performance.now();
    await both('closing');
    await both('expired');
    assert.ok(performance.now() - started >= 55000);
    await post(reader,'read',3,409);
    await post(reader,'start-index',3,403);
    await post(owner,'start-index',3,204);
    await both('starting');
    assert.equal((await both('pending')).mode,'configIndex');
    await post(owner,'approve',4,409);
    await post(reader,'approve-index',4,403);
    await post(reader,'reserve',4,409);
    await post(owner,'approve-index',4,204);
    await both('approving');
    const grant = await both('active');
    assert.equal(grant.mode,'configIndex');
    for (const action of ['rename','receipt','snapshot']) await post(owner,action,4,409);
    const index = createLabReader(Object.freeze({epoch:4,mode:grant.mode}),performance.now()+grant.remaining,send);
    assert.ok(await index.ready);
    const manifest = await index.read();
    assert.deepEqual([manifest.generation,manifest.items,manifest.widgets,manifest.config,manifest.layout,manifest.scenario],
      [3,152,107,307,811,23]);
    assert.equal(records.at(-1)[4],58+manifest.length);
    assert.ok(manifest.length<=128);
    assert.deepEqual(await index.read(),manifest);
    await post(owner,'revoke',4,204);
    await both('closing');
    await both('revoked');
    await post(reader,'read',4,409);
    assert.equal(await index.read(),null);
    index.close();
    await post(reader,'start-catalog',4,403);
    await post(owner,'start-catalog',4,204);
    await both('starting');
    assert.equal((await both('pending')).mode,'catalog');
    await post(owner,'approve-index',5,409);
    await post(owner,'approve',5,409);
    await post(reader,'approve-catalog',5,403);
    await post(owner,'approve-catalog',5,204);
    await both('approving');
    const session = await both('active');
    assert.equal(session.mode,'catalog');
    for (const action of ['rename','snapshot','receipt']) await post(owner,action,5,409);
    const catalogs = createLabReader(Object.freeze({epoch:5,mode:session.mode}),performance.now()+session.remaining,send);
    assert.ok(await catalogs.ready);
    records.length = 0;
    const set = await catalogs.read();
    assert.equal(set.generation,3);
    assert.deepEqual(set.items.map(x=>x.subtype),['Variable','VButton','Loging']);
    assert.deepEqual(set.widgets.map(x=>x.name),['text','toggle','chart1']);
    const pages = records.filter(r=>r[0]==='/read/5');
    assert.equal(pages.length,8);
    assert.ok(pages.every((r,i)=>r[1]===32 && r[2]===200 && r[4]<=281 && r[5]===i+1));
    await post(owner,'revoke',5,204);
    await both('closing');
    await both('revoked');
    assert.equal(await catalogs.read(),null);
    catalogs.close();
    await post(reader,'start-bindings',5,403);
    await post(owner,'start-bindings',5,204);
    await both('starting');
    assert.equal((await both('pending')).mode,'bindings');
    for(const action of ['approve-index','approve-catalog','approve']) await post(owner,action,6,409);
    await post(reader,'approve-bindings',6,403);
    await post(owner,'approve-bindings',6,204);
    await both('approving');
    const link=await both('active');
    assert.equal(link.mode,'bindings');
    for(const action of ['rename','snapshot','receipt']) await post(owner,action,6,409);
    const bindings=createLabReader(Object.freeze({epoch:6,mode:link.mode}),performance.now()+link.remaining,send);
    assert.ok(await bindings.ready);
    records.length=0;
    const result=await bindings.read();
    assert.equal(result.generation,3);
    assert.deepEqual(result.rows.map(row=>[row.id,row.view?.name,row.view?.tab]),[
      ['t1','text','Дом'],['switch1','toggle','Дом'],['trend','chart1','История'],['aux',undefined,undefined]]);
    assert.ok(result.rows[2].view.date);
    assert.doesNotMatch(JSON.stringify(result),/not-exported|logid|topic|onStart|"val"/);
    const frames=records.filter(r=>r[0]==='/read/6');
    assert.equal(frames.length,10);
    assert.ok(frames.every((r,i)=>r[1]===32 && r[2]===200 && r[4]<=281 && r[5]===i+1));
    control.close();
    await display.expect('closing');
    await display.expect('closed');
    assert.equal(await bindings.read(),null);
    bindings.close();
    console.log('I7 passed: exclusive grant, ten bounded records, dashboard bindings and closure');
    console.log('I6 passed: exclusive scope, eight bounded frames, complete generation and closure');
    console.log('I5 passed: separate owner consent, metadata-only read, bounded repeat and closure');
    console.log('G11 passed: consent, denial, revoke, expiry, disconnect and H2/H3 local rename, conflict, deduplication and readback after restart');
  } finally {
    control.close();
    display.close();
  }
}
