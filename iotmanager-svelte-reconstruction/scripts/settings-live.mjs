// Local synthetic G10 lab. Invoked by tools/run_rpc_mqtt_lab.py only.
// The owner pipe, MQTT client and browser origins are deliberately separate.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import tls from 'node:tls';
import {build} from 'vite';
import {svelte} from '@sveltejs/vite-plugin-svelte';
import {attachSettingsTransport} from '../src/lib/mqttSettingsTransport.js';
import {tcp, host, credentials, connect, identity} from './settings-lab-common.mjs';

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
  return {epoch, stage, remaining: Math.max(0, Math.floor((active?.deadline || 0) - performance.now()))};
}
function announce(next) {
  stage = next;
  const event = 'data: ' + JSON.stringify(state()) + '\n\n';
  for (const clients of Object.values(pages)) for (const client of clients) client.write(event);
}
function finish(run, reason) {
  if (!run || run !== active) return;
  active = null;
  clearTimeout(run.timer);
  run.transport?.close();
  run.socket.destroy();
  if (run.device?.exitCode === null) run.device.kill();
  announce(reason);
}
function timeout(run, delay) {
  clearTimeout(run.timer);
  run.timer = setTimeout(() => finish(run,'failed'), delay);
}
async function enable(run) {
  const {client, ack} = await connect('reader');
  try {
    const session = await identity(run.epoch);
    if (active !== run || stage !== 'approving') return client.end(true);
    const current = () => active === run && performance.now() < run.deadline ? session : null;
    const transport = attachSettingsTransport(client, ack, current);
    if (!transport) throw Error('No transport');
    run.transport = transport;
    transport.ended.then(() => {
      if (active === run && stage === 'active') finish(run,'closed');
    });
    if (!await transport.ready && stage !== 'closing') throw Error('No subscription');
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
async function start() {
  const run = {epoch: ++epoch, sequence: 0, socket: tls.connect({host,port:tcp,...credentials('device')})};
  active = run;
  announce('starting');
  timeout(run,8000);
  const fail = () => finish(run,'failed');
  run.socket.on('error',fail);
  try {
    await once(run.socket,'secureConnect');
    if (active !== run) return;
    if (!run.socket.authorized) return fail();
    const child = spawn('./device',[String(epoch),'--live'],{stdio:['pipe','pipe','pipe','pipe']});
    run.device = child;
    child.on('error',fail);
    child.on('close',code => finish(run,code === 0 && run.outcome || 'failed'));
    for (const pipe of child.stdio) pipe.on('error',fail);
    createInterface({input:child.stderr}).on('line',line => deviceEvent(run,line));
    run.socket.pipe(child.stdin);
    child.stdout.pipe(run.socket);
  } catch { fail(); }
}

function closeOwner() {
  if (!active || stage === 'closing') return;
  if (stage === 'starting') return finish(active,'closed');
  announce('closing');
  active.transport?.close();
  active.expected = 'CLOSED';
  timeout(active,3000);
  active.device.stdio[3].write('L');
}

function decide(action) {
  if (action === 'start' && !active && epoch < 192) {
    void start();
    return true;
  }
  const run = active;
  if (!run || performance.now() >= run.deadline) return false;
  if (stage === 'pending' && action === 'approve') {
    announce('approving');
    run.device.stdio[3].write('A');
  } else if ((stage === 'pending' && action === 'deny') ||
             (['active','approving'].includes(stage) && action === 'revoke')) {
    announce('closing'); // invalidate browser reads before awaiting device acknowledgement
    run.transport?.close();
    run.expected = action === 'deny' ? 'DENIED' : 'REVOKED';
    timeout(run,3000);
    run.device.stdio[3].write(action === 'deny' ? 'D' : 'R');
  } else return false;
  return true;
}
async function read() {
  const run = active;
  if (stage !== 'active' || !run || run.busy || performance.now() >= run.deadline) return null;
  run.busy = true;
  try {
    // Sequence belongs to the dedicated broker connection, across page reloads.
    const value = await run.transport.read(++run.sequence);
    if (!value || active !== run || stage !== 'active' || performance.now() >= run.deadline) return null;
    const {name, timezone, revision, length} = value;
    return {name, timezone, revision, length};
  } finally {
    run.busy = false;
  }
}

const servers = [];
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
        req.headers['x-lab'] !== 'settings' || req.headers['transfer-encoding'] ||
        Number(req.headers['content-length'] || 0) !== 0) return send(403);
    const match = /^\/(start|approve|deny|revoke|read)\/(\d+)$/.exec(req.url);
    if (!match || (role === 'reader') !== (match[1] === 'read')) return send(403);
    if (match[2] !== String(epoch) || !pages.owner.size) return send(409);
    if (role === 'owner') return send(decide(match[1]) ? 204 : 409);
    const value = await read().catch(() => null);
    return value ? send(200,JSON.stringify(value),'application/json') : send(409);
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
if (process.argv[4] === '--check') {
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
