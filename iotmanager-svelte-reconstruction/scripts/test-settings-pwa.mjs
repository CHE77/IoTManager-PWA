// H5. Run only through the firmware lab launcher in its temporary directory.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {build,preview} from 'vite';
import mqtt from 'mqtt';
import {host} from './settings-lab-common.mjs';
import {events} from './test-settings-live.mjs';
import {startChrome} from './lab-chrome.mjs';
import {createLabReader} from '../lab/settingsReader.js';
import {root} from '../lab/settingsRoutes.js';
import {CLASSIC_PROFILE_KEY} from '../src/lib/classicProfiles.js';

const [,segment,id] = root.split('/');
const prefix = '/'+segment;
const initial = 'Теплица';
const changed = 'Сад 🌱 <b>2</b>';
const alias = 'Прежнее имя';

async function production(project) {
  const outDir = resolve('pwa');
  await build({root:project,envFile:false,configFile:project+'vite.config.js',
    logLevel:'error',build:{outDir}});
  // Static production files only. No dev server, hardware proxies or user's dist.
  return preview({root:project,envFile:false,configFile:false,logLevel:'error',
    build:{outDir},preview:{host,port:0,strictPort:true}});
}

async function readBack(origin,event) {
  assert.equal(event.stage,'active');
  assert.ok(event.remaining>0);
  const send = (path,options) => fetch(origin+path,{
    ...options,headers:{...options.headers,Origin:origin}
  });
  const reader = createLabReader({epoch:event.epoch},performance.now()+event.remaining,send);
  try {
    assert.ok(await reader.ready);
    const snapshot = await reader.read();
    assert.ok(snapshot,'Verified settings read failed');
    assert.equal(snapshot.timezone,2);
    return snapshot;
  } finally { reader.close(); }
}

async function begin(page,feed,epoch) {
  await page.click(epoch===1?'Начать сессию':'Новая сессия');
  await feed.expect('starting');
  await feed.expect('pending');
  await page.click('Разрешить чтение');
  await feed.expect('approving');
  const event = await feed.expect('active');
  assert.equal(event.epoch,epoch);
  return event;
}

async function revoke(page,feed) {
  await page.click('Отозвать доступ');
  // No extra changed event is allowed after a rejected write.
  await feed.expect('closing');
  await feed.expect('revoked');
  await page.shows('Доступ отозван');
}

async function draft(page,name) {
  await page.click('Изменить имя на стенде');
  await page.until('document.querySelector("#draft-name")?.value==='+JSON.stringify(initial),'owner snapshot');
  await page.evaluate('(()=>{const field=document.querySelector("#draft-name");field.value='+
    JSON.stringify(name)+';field.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await page.click('Сохранить на стенде');
}

async function checkLabel(app,name) {
  await app.until('document.querySelector(".device-info dd bdi")?.textContent==='+JSON.stringify(name),
    'controller name');
  await app.shows(name+' · выбран');
  await app.shows('Новая публикация в текущем подключении');
  assert.ok(await app.evaluate('document.querySelector(".device-info").innerText.includes('+JSON.stringify(id)+')'));
  assert.ok(await app.evaluate('!document.querySelector(".device-info dd b")'));
  assert.ok(await app.evaluate('!document.body.innerText.includes("На связи ·")'));
  assert.ok(await app.evaluate('document.documentElement.scrollWidth<=innerWidth'));
}

async function connect(app,client) {
  const message = once(client,'message',{signal:AbortSignal.timeout(6000)});
  await app.click('Подключить');
  const [topic,payload,packet] = await message;
  assert.equal(topic,prefix);
  assert.equal(String(payload),'HELLO');
  assert.equal(packet.retain,false);
}

async function scenario(browser,appUrl,owner,reader,feed,client,ws) {
  // Never derive a publication from the draft, the owner's HTTP result or
  // the journal. Only a verified settings projection supplies a name.
  const publish = snapshot => client.publishAsync(root+'/info',JSON.stringify({
    id,name:snapshot.name,protocol:1,platform:'ESP8266',capabilities:['info','rpc-disabled']
  }),{retain:true,qos:1});
  const primary = await browser.page(owner+'/');
  const second = await browser.page(owner+'/');
  const app = await browser.page(appUrl);
  await app.shows('Подключить');
  await app.evaluate('navigator.serviceWorker.ready.then(()=>true)');
  const profile = {name:'H5',url:'ws://'+host+':'+ws+'/mqtt',prefix,username:'',discovery:true,
    devices:[{id:'legacy',name:'Старый контроллер'},{id,name:alias}]};
  const saved = JSON.stringify({selected:profile.name,profiles:[profile]});
  await app.evaluate('localStorage.setItem('+JSON.stringify(CLASSIC_PROFILE_KEY)+','+JSON.stringify(saved)+')');
  await app.command('Page.reload');
  await app.click(alias);

  await feed.expect('idle');
  const active = await begin(primary,feed,1);
  await connect(app,client);
  const before = await readBack(reader,active);
  assert.equal(before.name,initial);
  await publish(before);
  await checkLabel(app,before.name);
  await draft(second,'Устаревший вариант');
  await draft(primary,changed);
  await checkLabel(app,before.name);
  await primary.click('Подтвердить');
  await primary.shows('Название сохранено и проверено.');
  const event = await feed.expect('active');
  assert.equal(event.changed,true);
  assert.equal(event.epoch,active.epoch);
  const after = await readBack(reader,event);
  assert.notEqual(after.revision,before.revision);
  assert.equal(after.name,changed);
  await publish(after);
  await checkLabel(app,after.name);
  await second.click('Подтвердить');
  await second.shows('Ваш вариант не записан');
  await revoke(primary,feed);

  await app.click('Отключить');
  await app.shows('Брокер: offline');
  // Simulate a broker with an older retained publication between connections.
  await publish(before);
  const restarted = await begin(primary,feed,2);
  await connect(app,client);
  await app.shows('Другое имя у брокера');
  await app.shows(changed+' · выбран');
  const restored = await readBack(reader,restarted);
  assert.deepEqual(restored,after);
  await publish(restored);
  await checkLabel(app,restored.name);
  assert.ok(await app.evaluate('!document.body.innerText.includes("Другое имя у брокера")'));
  await revoke(primary,feed);

  await app.command('Network.emulateNetworkConditions',{
    offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1
  });
  await app.shows('Нет сети');
  const oldTime = await app.evaluate('performance.timeOrigin');
  await app.command('Page.reload');
  await app.until('performance.timeOrigin!=='+oldTime+'&&document.readyState==="complete"','offline launch');
  await app.shows('Нет сети');
  await app.shows(changed);
  await app.shows('Старый контроллер');
  await app.shows('ID · '+id);
  assert.ok(await app.evaluate('!document.querySelector("button")'));
  const stored = await app.evaluate('JSON.parse(localStorage.getItem('+JSON.stringify(CLASSIC_PROFILE_KEY)+'))');
  const devices = stored.profiles[0].devices;
  assert.deepEqual(devices[0],profile.devices[0]);
  assert.ok(devices[1].lastName.at>0);
  assert.deepEqual(devices[1],{id,name:alias,lastName:{value:changed,at:devices[1].lastName.at}});

  const summary = await browser.page(reader+'/');
  await primary.click('Сводка конфигурации');
  await feed.expect('starting');
  assert.equal((await feed.expect('pending')).mode,'configIndex');
  await primary.click('Разрешить сводку');
  await feed.expect('approving');
  assert.equal((await feed.expect('active')).mode,'configIndex');
  assert.ok(await primary.evaluate('!document.querySelector("#draft-name")'));
  await summary.click('Получить сводку');
  await summary.shows('Поколение 3');
  for (const width of [360,768,1366]) {
    await summary.command('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await summary.evaluate('document.documentElement.scrollWidth<=innerWidth'));
    assert.deepEqual(await summary.evaluate('[...document.querySelectorAll(".manifest dd")].map(e=>e.textContent)'),
      [152,107,307,811,23,1400].map(n=>n.toLocaleString('ru-RU')+' Б'));
    assert.ok(await summary.evaluate('!document.querySelector(".settings-safe")'));
  }
  await summary.click('Обновить сводку');
  await summary.shows('Поколение 3');
  await revoke(primary,feed);
  await summary.shows('Доступ отозван');
  assert.ok(await summary.evaluate('!document.querySelector(".manifest")'));
  console.log('I5 browser passed: owner scope, five sizes, refresh, mobile and revoke');
  await primary.click('Каталоги модулей и виджетов');
  await feed.expect('starting');
  assert.equal((await feed.expect('pending')).mode,'catalog');
  await primary.click('Разрешить каталоги');
  await feed.expect('approving');
  assert.equal((await feed.expect('active')).mode,'catalog');
  await summary.click('Получить каталоги');
  await summary.shows('Поколение 3 · Оба каталога проверены');
  await summary.shows('VButton');
  for (const width of [360,768,1366]) {
    await summary.command('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await summary.evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await summary.click('Виджеты (3)');
    await summary.shows('chart1');
    await summary.click('Модули (3)');
    await summary.shows('Loging');
  }
  await summary.evaluate('(()=>{const el=document.querySelector(".catalogs input");el.value="vbtn";el.dispatchEvent(new Event("input"))})()');
  await summary.until('document.querySelectorAll(".catalogs li").length===1','catalog filter');
  await summary.click('Обновить каталоги');
  await summary.shows('Variable');
  await revoke(primary,feed);
  await summary.shows('Доступ отозван');
  assert.ok(await summary.evaluate('!document.querySelector(".catalogs")'));
  console.log('I6 browser passed: catalogs, search, refresh, mobile and revoke');
  await primary.click('Элементы и виджеты');
  await feed.expect('starting');
  assert.equal((await feed.expect('pending')).mode,'bindings');
  await primary.click('Разрешить привязки');
  await feed.expect('approving');
  assert.equal((await feed.expect('active')).mode,'bindings');
  await summary.click('Получить привязки');
  await summary.shows('Поколение 3 · Элементов — 4 · Виджетов — 4');
  for (const width of [360,768,1366]) {
    await summary.command('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await summary.evaluate('document.documentElement.scrollWidth<=innerWidth'));
    assert.deepEqual(await summary.evaluate('[...document.querySelectorAll(".binding strong")].map(e=>e.innerText)'),
      ['t1','switch1','trend','aux']);
    assert.ok(await summary.evaluate('!document.querySelector(".binding button,.binding input,.settings-safe,.catalogs")'));
  }
  const filter = i => summary.evaluate('(()=>{const s=document.querySelector(".bindings select");s.selectedIndex='+i+';s.dispatchEvent(new Event("change"))})()');
  await filter(2);
  await summary.shows('Дата графика · trend-date');
  assert.equal(await summary.evaluate('document.querySelectorAll(".binding").length'),1);
  await filter(3);
  await summary.shows('aux');
  assert.ok(await summary.evaluate('!document.querySelector(".binding code")'));
  await summary.click('Обновить привязки');
  await summary.shows('switch1');
  assert.ok(await summary.evaluate('!document.body.innerText.includes("not-exported")'));
  await revoke(primary,feed);
  await summary.shows('Доступ отозван');
  assert.ok(await summary.evaluate('!document.querySelector(".bindings")'));
  console.log('I7 browser passed: per-tab bindings, hidden item, chart date, refresh and revoke');
}

export async function checkPwa(project,owner,reader) {
  const [tcp,ws] = process.argv.slice(5,7).map(Number);
  for (const port of [tcp,ws]) assert.ok(Number.isInteger(port)&&port>0&&port<=65535);
  const server = await production(project);
  const url = 'http://'+host+':'+server.httpServer.address().port+'/?mode=mqtt-classic';
  let feed,client,browser;
  try {
    feed = await events(reader);
    client = mqtt.connect('mqtt://'+host+':'+tcp,{reconnectPeriod:0,connectTimeout:4000});
    await once(client,'connect');
    await client.subscribeAsync(prefix);
    browser = startChrome(process.argv[7]);
    await scenario(browser,url,owner,reader,feed,client,ws);
    console.log('H5 passed: owner rename, verified readback, Classic /info, conflict, restart, retained mismatch and offline PWA');
  } finally {
    feed?.close();
    client?.end(true);
    server.httpServer.close();
    server.httpServer.closeAllConnections();
    await browser?.close();
  }
}
