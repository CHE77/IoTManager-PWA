// Local synthetic G11 lab. Invoked by tools/run_rpc_mqtt_lab.py only.
// The owner pipe, MQTT client and browser origins are deliberately separate.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import tls from 'node:tls';
import {build} from 'vite';
import {svelte} from '@sveltejs/vite-plugin-svelte';
import {createRelay} from './settings-relay.mjs';
import {labRoutes} from '../lab/settingsRoutes.js';
import {tcp, host, credentials, connect} from './settings-lab-common.mjs';

const project = fileURLToPath(new URL('../',import.meta.url));
const [{output}] = await build({
  root: project, configFile: false, envFile: false, publicDir: false, logLevel: 'error',
  plugins: [svelte({configFile: false})],
  build: {write: false, lib: {entry: project + 'lab/live.js', formats: ['es']}}
});
const js = output.find(file => file.isEntry).code;
const css = output.find(file => file.fileName.endsWith('.css')).source;
const pages = {reader: new Set(), owner: new Set()};
let epoch = 0;
let stage = 'idle';
let active = null;

function state() {
  return {epoch, stage, mode:active?.mode,
    remaining: Math.max(0, Math.floor((active?.deadline || 0) - performance.now()))};
}
function announce(next) {
  stage = next;
  const event = 'data: ' + JSON.stringify(state()) + '\n\n';
  for (const clients of Object.values(pages)) for (const client of clients) client.write(event);
}
function finish(run, reason) {
  if (!run || run !== active) return;
  active = null;
  run.ownerReply?.(null);
  clearTimeout(run.timer);
  run.relay?.close();
  run.socket.destroy();
  if (run.device?.exitCode === null) run.device.kill();
  announce(reason);
}
function timeout(run, delay) {
  clearTimeout(run.timer);
  run.timer = setTimeout(() => finish(run,'failed'), delay);
}
async function enable(run) {
  const {client} = await connect('reader');
  try {
    if (active !== run || stage !== 'approving') return client.end(true);
    run.relay = createRelay(client, () => readable(run), () => finish(run,'closed'),run.mode);
    if (!await run.relay.ready && stage !== 'closing') throw Error('No subscription');
    if (active === run && stage === 'approving') announce('active');
  } catch {
    client.end(true);
    finish(run,'failed');
  }
}
function deviceEvent(run, line) {
  if (active !== run) return;
  if (line === 'READY' && stage === 'closing') return;
  if (line === 'PENDING' && stage === 'starting') {
    run.deadline = performance.now() + 60000;
    timeout(run,62000);
    announce('pending');
  } else if (line === 'READY' && stage === 'approving') {
    void enable(run).catch(() => finish(run,'failed'));
  } else if (line === 'EXPIRED' || (stage === 'closing' && line === run.expected)) {
    // Wait for a clean exit, including sanitizer checks, before confirming.
    run.outcome = line.toLowerCase();
    if (stage !== 'closing') announce('closing');
    timeout(run,3000);
  } else {
    finish(run,'failed');
  }
}
const modes = [
  {mode:'settingsSafe',start:'start',approve:'approve',flag:'--live',action:'A'},
  {mode:'configIndex',start:'start-index',approve:'approve-index',flag:'--index',action:'I'},
  {mode:'catalog',start:'start-catalog',approve:'approve-catalog',flag:'--catalog',action:'C'},
  {mode:'bindings',start:'start-bindings',approve:'approve-bindings',flag:'--bindings',action:'B'}
];
async function start(spec) {
  const run = {epoch: ++epoch, mode:spec.mode, spec, socket: tls.connect({host,port:tcp,...credentials('device')})};
  active = run;
  announce('starting');
  timeout(run,8000);
  const fail = () => finish(run,'failed');
  run.socket.on('error',fail);
  try {
    await once(run.socket,'secureConnect');
    if (active !== run) return;
    if (!run.socket.authorized) return fail();
    const child = spawn('./device',[String(epoch),spec.flag],{stdio:['pipe','pipe','pipe','pipe','pipe']});
    run.device = child;
    child.on('error',fail);
    child.on('close',code => finish(run,code === 0 && run.outcome || 'failed'));
    for (const pipe of child.stdio) pipe.on('error',fail);
    createInterface({input:child.stderr}).on('line',line => deviceEvent(run,line));
    createInterface({input:child.stdio[4]}).on('line',line => {
      const match = /^([A-Z_]+) (\d+) ([\s\S]*)$/.exec(line);
      if (!match || !run.ownerReply) return fail();
      run.ownerReply({status:match[1],revision:Number(match[2]),name:match[3]});
    });
    run.socket.pipe(child.stdin);
    child.stdout.pipe(run.socket);
  } catch { fail(); }
}

function closeOwner() {
  if (!active || stage === 'closing') return;
  if (stage === 'starting') return finish(active,'closed');
  announce('closing');
  active.relay?.close();
  active.expected = 'CLOSED';
  timeout(active,3000);
  active.device.stdio[3].write('L');
}

function decide(action) {
  const spec = modes.find(m=>m.start===action);
  if (spec && !active && epoch < 192) {
    void start(spec);
    return true;
  }
  const run = active;
  if (!run || performance.now() >= run.deadline) return false;
  if (stage === 'pending' && action === run.spec.approve) {
    announce('approving');
    run.device.stdio[3].write(run.spec.action);
  } else if ((stage === 'pending' && action === 'deny') ||
             (['active','approving'].includes(stage) && action === 'revoke')) {
    announce('closing'); // invalidate browser reads before awaiting device acknowledgement
    run.relay?.close();
    run.expected = action === 'deny' ? 'DENIED' : 'REVOKED';
    timeout(run,3000);
    run.device.stdio[3].write(action === 'deny' ? 'D' : 'R');
  } else return false;
  return true;
}
function readable(run) {
  return run && active === run && stage === 'active' && performance.now() < run.deadline;
}
async function exchange(req,run) {
  const parts = [];
  for await (const part of req) parts.push(part);
  if (!readable(run) || !req.complete) return null;
  return run.relay.exchange(Buffer.concat(parts));
}

const servers = [];
// A separate local, synthetic owner action. The reader cannot select it,
// and no write command is sent to MQTT. The child checks the lease again.
async function localName(req,run,action) {
  const n = Number(req.headers['content-length'] || 0);
  const command = {snapshot:'S',rename:'W',receipt:'Q'}[action];
  if (!Number.isInteger(n) || (command === 'S' ? n !== 0 : command === 'Q' ? n !== 32 :
      n < 37 || n > 132) || (n && req.headers['content-type'] !== 'application/octet-stream'))
    return null;
  const parts = [];
  for await (const part of req) parts.push(part);
  if (!req.complete || !readable(run) || run.ownerReply) return null;
  return new Promise(resolve => {
    const timer = setTimeout(() => finish(run,'failed'),3000);
    run.ownerReply = reply => {
      clearTimeout(timer);
      run.ownerReply = null;
      if (reply?.status === 'APPLIED' && readable(run)) {
        // Discard stale panels. The next name still requires a verified read.
        const event = 'data: '+JSON.stringify({...state(),changed:true})+'\n\n';
        for (const page of pages.reader) page.write(event);
      }
      resolve(readable(run) ? reply : null);
    };
    run.device.stdio[3].write(Buffer.concat([Buffer.from([command.charCodeAt(0),n]),...parts]));
  });
}

async function listen(role, readerUrl = '') {
  const server = createServer(async (req,res) => {
    const origin = 'http://' + host + ':' + server.address().port;
    const send = (code,body = '',type = 'text/plain') => {
      res.writeHead(code,{'Content-Type':type+'; charset=utf-8'});
      res.end(body);
    };
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if (req.headers.host !== new URL(origin).host ||
        (req.headers.origin && req.headers.origin !== origin)) return send(403);
    if (req.method === 'GET') {
      if (req.url === '/') return send(200,'<!doctype html><html lang="ru"><meta charset="utf-8">'+
        '<meta name="viewport" content="width=device-width, initial-scale=1">'+
        '<link rel="stylesheet" href="/style.css"><body data-reader="'+readerUrl+'">'+
        '<script type="module" src="/app.js"></script></body></html>', 'text/html');
      if (req.url === '/app.js') return send(200,js,'text/javascript');
      if (req.url === '/style.css') return send(200,css,'text/css');
      if (req.url === '/events') {
        res.writeHead(200,{'Content-Type':'text/event-stream'});
        pages[role].add(res);
        res.write('data: '+JSON.stringify(state())+'\n\n');
        res.on('close',() => {
          pages[role].delete(res);
          if (role === 'owner' && !pages.owner.size) closeOwner();
        });
        return;
      }
      return send(404);
    }
    if (req.method !== 'POST' || req.headers.origin !== origin ||
        req.headers['x-lab'] !== 'settings' || req.headers['transfer-encoding']) return send(403);
    const match = /^\/(start|start-index|start-catalog|start-bindings|approve|approve-index|approve-catalog|approve-bindings|deny|revoke|reserve|read|snapshot|rename|receipt)\/(\d+)$/.exec(req.url);
    if (!match || (role === 'reader') !== ['reserve','read'].includes(match[1])) return send(403);
    if (match[2] !== String(epoch) || !pages.owner.size) return send(409);
    const action = match[1];
    if (['snapshot','rename','receipt'].includes(action)) {
      if (role !== 'owner' || !readable(active) || active.mode!=='settingsSafe') return send(409);
      const reply = await localName(req,active,action).catch(() => null);
      return reply ? send(200,JSON.stringify(reply),'application/json') : send(409);
    }
    if (action !== 'read' && Number(req.headers['content-length'] || 0)) return send(400);
    if (role === 'owner') return send(decide(action) ? 204 : 409);
    const run = active;
    if (!readable(run)) return send(409);
    if (action === 'read' && (req.headers['content-type'] !== 'application/octet-stream' ||
        req.headers['content-length'] !== String(labRoutes(run.mode).requestSize))) return send(400);
    const value = action === 'reserve' ? run.relay.reserve() : await exchange(req,run).catch(() => null);
    if (!value || !readable(run)) return send(409);
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':value.length});
    res.end(value);
  });
  servers.push(server);
  server.listen(0,host);
  await once(server,'listening');
  return 'http://' + host + ':' + server.address().port;
}

const reader = await listen('reader');
const owner = await listen('owner',reader);
function stop() {
  finish(active,'closed');
  for (const server of servers) {
    server.close();
    server.closeAllConnections();
  }
}
if (process.argv[4] === '--check-pwa') {
  try {
    const {checkPwa} = await import('./test-settings-pwa.mjs');
    await checkPwa(project,owner,reader);
  } finally { stop(); }
} else if (process.argv[4] === '--check') {
  try {
    const {check} = await import('./test-settings-live.mjs');
    await check(owner,reader);
  } finally { stop(); }
} else {
  console.log('Владелец  ' + owner + '/\nЧтение    ' + reader + '/');
  console.log('Стенд работает 50 минут. Для остановки нажмите Ctrl+C.');
  const timer = setTimeout(stop,50*60*1000);
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,() => { clearTimeout(timer); stop(); });
}
