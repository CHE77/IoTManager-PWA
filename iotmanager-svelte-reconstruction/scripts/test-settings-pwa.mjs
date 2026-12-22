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
import {makeLayout} from '../src/lib/config.js';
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
  await app.shows('MQTT · Подключено');
  assert.ok(await app.evaluate('document.querySelector("#connection-settings").hidden&&document.querySelector("#device-details").hidden'));
  assert.ok(await app.evaluate('!document.body.innerText.includes("Пароль")&&document.querySelector(".overview").contains(document.activeElement)'));
  await app.click('Сведения');
  await app.shows('Сведения о контроллере');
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
  await app.shows('MQTT · Не подключено');
  assert.ok(await app.evaluate('!document.body.innerText.includes("Брокер недоступен")'));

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

  await app.click('Подключение');
  await app.shows('Прямое подключение MQTT');
  assert.ok(await app.evaluate('!document.querySelector("input[type=password]").value'));
  await app.click('Отключить');
  await app.shows('MQTT · Отключено');
  assert.ok(await app.evaluate('!document.querySelector("#connection-settings").hidden&&!document.querySelector(".overview")'));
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

  for (const name of ['first','second']) {
    await client.publishAsync(root+'/config',JSON.stringify({name,order:name==='first'?1:2,widget:'anydata',topic:root+'/'+name,page:'Дом'}));
  }
  await client.publishAsync(root+'/config',JSON.stringify({name:'third',order:3,widget:'anydata',topic:root+'/third',page:'Сад'}));
  await app.shows('third');
  await app.click('Сведения');
  await checkOverview(app);
  await checkTabMenu(app,'Сад','third');
  await checkPageOrder(app,['Дом','Сад']);
  await resetPageOrder(app,['Дом','Сад']);
  await chooseTab(app,'Дом');
  await checkTabOrder(app,['first','second']);
  await chooseTab(app,'Все вкладки');
  await app.until('document.querySelector(".dashboard-grid .widget span")?.innerText==="second"','Classic order');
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

  assert.ok(stored.profiles[0].autoId);
  const restoredHello=once(client,'message',{signal:AbortSignal.timeout(6000)});
  await app.command('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  const [restoredTopic,restoredBody,restoredPacket]=await restoredHello;
  assert.equal(restoredTopic,prefix);
  assert.equal(String(restoredBody),'HELLO');
  assert.equal(restoredPacket.retain,false);
  await app.shows('MQTT · Подключено');
  await app.click('Подключение');
  await app.click('Отключить автовход');
  await app.shows('Автовход отключён');
  await app.click('Отключить');
  const disabledAt=await app.evaluate('performance.timeOrigin');
  await app.command('Page.reload');
  await app.until('performance.timeOrigin!=='+disabledAt+'&&document.readyState==="complete"','launch without auto login');
  await app.shows('MQTT · Не подключено');
  assert.ok(await app.evaluate('!JSON.stringify(localStorage).includes("autoId")'));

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
  await filter(0);
  await changeOrder(summary,'switch1');
  await summary.until('document.querySelector(".binding strong")?.innerText==="switch1"','binding order');
  await summary.click('Предпросмотр панели');
  await summary.shows('Макет без показаний');
  for (const width of [360,768,1366]) {
    await summary.command('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await summary.evaluate('document.documentElement.scrollWidth<=innerWidth'));
    assert.deepEqual(await summary.evaluate('[...document.querySelectorAll(".preview")].map(el=>el.dataset.item)'),
      ['switch1','t1','trend']);
    assert.ok(await summary.evaluate('!!document.querySelector(".preview input[type=date]:disabled")&&!!document.querySelector(".preview button:disabled")&&!document.querySelector(".preview :enabled")'));
  }
  await summary.click('Обновить привязки');
  await summary.shows('switch1');
  await summary.until('document.querySelector(".preview")?.dataset.item==="switch1"','refresh keeps local order');
  assert.equal(await summary.evaluate('localStorage.length'),0);
  assert.ok(await summary.evaluate('!document.body.innerText.includes("not-exported")'));
  await revoke(primary,feed);
  await summary.shows('Доступ отозван');
  assert.ok(await summary.evaluate('!document.querySelector(".bindings")'));
  console.log('I7 browser passed: per-tab bindings, hidden item, chart date, refresh and revoke');
}

async function checkOverview(app) {
  const select='document.querySelector(".overview select")';
  const switchTo=async device=>{
    await app.evaluate('(()=>{const s='+select+';s.value='+JSON.stringify(device)+';s.dispatchEvent(new Event("change"))})()');
    assert.equal(await app.evaluate(select+'.value'),device);
  };
  assert.equal(await app.evaluate(select+'.value'),id);
  assert.ok(await app.evaluate(select+'.selectedOptions[0].textContent.includes('+JSON.stringify(changed)+')'));
  assert.ok(await app.evaluate('!document.body.innerText.includes("Сведения о контроллере")'));
  for(const width of [320,360,768,1366]){
    await app.command('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await app.evaluate('document.documentElement.scrollWidth<=innerWidth'));
    assert.ok(await app.evaluate('document.querySelector(".dashboard-grid .widget").getBoundingClientRect().bottom<=innerHeight'));
  }
  await app.click('Подключение');
  await app.shows('Пароль');
  await app.click('Подключение');
  assert.ok(await app.evaluate('document.querySelector("#connection-settings").hidden'));
  await switchTo('legacy');
  assert.ok(await app.evaluate('!document.querySelector(".dashboard-grid,header .menu-toggle")'));
  await switchTo(id);
  await app.shows('third');
  await app.click('Локальная сеть');
  await app.click('Вернуться к MQTT');
  await app.shows('third');
  assert.equal(await app.evaluate(select+'.value'),id);
  assert.ok(await app.evaluate('document.querySelector("#connection-settings").hidden'));
}

async function changeOrder(page,id) {
  await page.click('Порядок элементов');
  await page.until('document.querySelector("dialog[open] li")','order dialog');
  assert.ok(await page.evaluate('document.querySelector("dialog[open]").scrollWidth<=document.querySelector("dialog[open]").clientWidth'));
  await page.evaluate('document.querySelector('+JSON.stringify('dialog[open] button[aria-label="Выше '+id+'"]')+').click()');
  await page.click('Применить');
  await page.until('!document.querySelector("dialog[open]")','order saved');
}

async function checkTabOrder(page,ids){
  const before=await page.evaluate('JSON.stringify(localStorage)');
  const open=async()=>{
    await page.click('Порядок элементов');
    await page.until('document.querySelector("dialog[open] .scope")','tab-specific order');
    assert.deepEqual(await page.evaluate('[...document.querySelectorAll("dialog[open] li strong")].map(n=>n.innerText)'),ids);
    await page.evaluate('document.querySelectorAll("dialog[open] li")[1].querySelector("button").click()');
    await page.click('Сравнить');
    await page.until('document.querySelector("dialog[open] tr.changed")','order comparison');
    const labels=await page.evaluate('[...document.querySelectorAll("dialog[open] tr.changed")].map(row=>[...row.querySelectorAll("td")].map(td=>td.querySelector("small")?.innerText||td.innerText))');
    assert.deepEqual(labels,[[ids[0],ids[1]],[ids[1],ids[0]]]);
    assert.equal(await page.evaluate('JSON.stringify(localStorage)'),before);
  };
  await open();
  for(const width of [320,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll("dialog[open],dialog[open] .list")].every(n=>n.scrollWidth<=n.clientWidth)'));
  }
  await page.click('Изменить');
  await page.click('Отмена');
  assert.equal(await page.evaluate('JSON.stringify(localStorage)'),before);
  await open();
  await page.click('Применить');
  await page.until('!document.querySelector("dialog[open]")','applied tab order');
}

const menuLabels=page=>page.evaluate('[...document.querySelectorAll(".tab-dialog[open] nav button")].map(b=>b.innerText.trim())');
async function closeDrawer(page){
  await page.evaluate('document.querySelector(".tab-dialog[open] .shade").click()');
  await page.until('!document.querySelector(".tab-dialog[open]")','drawer closed');
}
async function openPageOrder(page){
  await page.click('Порядок вкладок');
  await page.until('document.querySelector(".tab-dialog dialog[open] li")','page order editor');
}
async function resetPageOrder(page,expected){
  await page.evaluate('document.querySelector("header .menu-toggle").click()');
  await openPageOrder(page);
  await page.click('Сбросить');
  assert.deepEqual(await menuLabels(page),['Все вкладки',...expected]);
  await closeDrawer(page);
}
async function checkPageOrder(page,expected){
  const state=()=>page.evaluate('JSON.stringify(Object.entries(localStorage).filter(([key])=>key.startsWith("iotm.order.")))');
  const before=await state();
  const grid=()=>page.evaluate('[...document.querySelectorAll(".dashboard-grid .panel h2")].map(h=>h.innerText)');
  assert.deepEqual(await grid(),expected);
  await page.evaluate('document.querySelector("header .menu-toggle").click()');
  await page.until('document.querySelector(".tab-dialog[open] .drawer")?.getBoundingClientRect().left===0','drawer opened');
  const move=async()=>{
    await openPageOrder(page);
    assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".tab-dialog dialog[open] li strong")].map(n=>n.innerText)'),expected);
    await page.evaluate('document.querySelectorAll(".tab-dialog dialog[open] li")[1].querySelector("button").click()');
  };
  await move();
  await page.command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await page.command('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await page.until('!document.querySelector(".tab-dialog dialog[open]")','escape only closes editor');
  assert.deepEqual(await menuLabels(page),['Все вкладки',...expected]);
  await move();
  await page.click('Сравнить');
  await page.until('document.querySelector(".tab-dialog tr.changed")','tab comparison');
  for(const width of [320,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".tab-dialog[open] .drawer,.tab-dialog dialog[open],.tab-dialog dialog[open] .list")].every(n=>n.scrollWidth<=n.clientWidth)'));
  }
  assert.deepEqual(await grid(),expected);
  await page.click('Применить');
  const reversed=expected.slice().reverse();
  assert.deepEqual(await menuLabels(page),['Все вкладки',...reversed]);
  await closeDrawer(page);
  assert.deepEqual(await grid(),reversed);
  assert.equal(await state(),before);
}

async function checkTabMenu(page,tab,widget) {
  const open=async()=>{
    await page.evaluate('document.querySelector("header .menu-toggle").click()');
    await page.until('document.querySelector(".tab-dialog[open] .drawer")?.getBoundingClientRect().left===0','menu at left edge');
  };
  const closed=()=>page.until('!document.querySelector(".tab-dialog[open]")','closed menu');
  const choose=async name=>{
    await page.evaluate('[...document.querySelectorAll(".tab-dialog[open] nav button")].find(b=>b.textContent.trim()==='+JSON.stringify(name)+').click()');
    await closed();
  };
  for(const width of [360,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:width<600});
    await open();
    const buttons=await page.evaluate('[...document.querySelectorAll(".tab-dialog[open] nav button")].map(b=>b.getBoundingClientRect().toJSON())');
    assert.equal(buttons.length,3);
    assert.ok(buttons.every((b,i)=>b.x===buttons[0].x&&b.right<=width&&(!i||b.top>=buttons[i-1].bottom)));
    if(width===360){
      await page.command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await page.command('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await closed();
    }else if(width===768){
      await page.evaluate('document.querySelector(".tab-dialog[open] .shade").click()');
      await closed();
    }else await choose(tab);
  }
  assert.equal(await page.evaluate('document.querySelectorAll(".dashboard-grid .panel").length'),1);
  assert.equal(await page.evaluate('document.querySelector(".dashboard-grid .widget span").innerText.trim()'),widget);
  await open();
  assert.equal(await page.evaluate('document.querySelector(".tab-dialog[open] [aria-current]").innerText.trim()'),tab);
  await choose('Все вкладки');
  assert.equal(await page.evaluate('document.querySelectorAll(".dashboard-grid .panel").length'),2);
}

async function checkOrderDraft(page) {
  const state=()=>page.evaluate('JSON.stringify([localStorage,sessionStorage,sent.filter(c=>c!=="/pi")])');
  const before=await state();
  const setWeight=value=>page.evaluate(`(()=>{
    const field=document.querySelector('.order-draft input[aria-label="Порядок a"]');
    field.value=${JSON.stringify(value)};
    field.dispatchEvent(new Event('input'));
  })()`);
  const clickDraft=async label=>{
    const selector='[...document.querySelectorAll(".order-draft[open] button")].find(b=>!b.disabled&&b.innerText.trim()==='+JSON.stringify(label)+')';
    await page.until(selector,label);
    await page.evaluate(selector+'.click()');
  };
  const open=async()=>{
    await page.click('Черновик панели');
    await page.until('document.querySelector(".order-draft[open] .entry")','draft opened');
  };
  await open();
  await setWeight('');
  await page.shows('Исправьте значения порядка');
  assert.ok(await page.evaluate('[...document.querySelectorAll(".order-draft .buttons button")].every(b=>b.disabled)'));
  await setWeight('-1,5');
  await page.shows('Изменено · 1 из 3');
  await page.evaluate('document.querySelector(".order-draft input[type=checkbox]").click()');
  assert.equal(await page.evaluate('document.querySelectorAll(".order-draft .entry").length'),1);
  await clickDraft('Сбросить черновик');
  assert.equal(await page.evaluate('document.querySelector(\'.order-draft input[aria-label="Порядок a"]\').value'),'9');
  await setWeight('0');
  for(const width of [360,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".order-draft[open],.order-draft .body")].every(el=>el.scrollWidth<=el.clientWidth)'));
  }
  await clickDraft('Предпросмотр панели');
  const first='document.querySelector(".order-draft dialog[open] .binding code")?.innerText';
  await page.until(first+'==="a"','edited preview');
  await clickDraft('Исходная панель');
  await page.until(first+'==="b"','original preview');
  await clickDraft('Закрыть');
  await clickDraft('Отмена');
  await page.until('!document.querySelector(".order-draft")','draft cancellation');
  assert.equal(await state(),before);
  await open();
  await setWeight('-7');
  await clickDraft('Применить в браузере');
  await page.until('!document.querySelector(".order-draft")','draft applied');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".local-config li strong")].map(n=>n.innerText)'),['A','B','HIDDEN']);
  assert.deepEqual(await page.evaluate('JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("iotm.order.v1."))))'),['a','b','hidden']);
  const [,session,commands]=JSON.parse(await state());
  assert.deepEqual([session,commands],JSON.parse(before).slice(1));
  console.log('LAN order draft passed: invalid values, comparison, cancel, responsive layout and local-only apply');
}

async function chooseTab(page,name){
  await page.evaluate('document.querySelector("header .menu-toggle").click()');
  await page.until('document.querySelector(".tab-dialog[open]")','local tab menu');
  await page.evaluate('[...document.querySelectorAll(".tab-dialog[open] nav button")].find(b=>b.textContent.trim()==='+JSON.stringify(name)+').click()');
  await page.until('!document.querySelector(".tab-dialog[open]")','tab choice');
}

async function checkLocalFilters(page){
  const labels=()=>page.evaluate('[...document.querySelectorAll(".local-config li strong")].map(n=>n.innerText)');
  const filter=value=>page.evaluate('(()=>{const s=document.querySelector(".filters select");s.value='+JSON.stringify(value)+';s.dispatchEvent(new Event("change"))})()');
  const state=()=>page.evaluate('JSON.stringify([localStorage,sessionStorage,sent.filter(c=>c!=="/pi")])');
  const before=await state();
  await filter('widget');
  assert.deepEqual(await labels(),['B','A']);
  await filter('hidden');
  assert.deepEqual(await labels(),['HIDDEN']);
  await page.evaluate('(()=>{const s=document.querySelector(".local-config input[type=search]");s.value="missing";s.dispatchEvent(new Event("input"))})()');
  await page.shows('Нет совпадений.');
  await page.click('Сбросить фильтры');
  assert.deepEqual(await labels(),['B','A','HIDDEN']);
  assert.equal(await state(),before);
}

async function undoLocal(page,label){
  const commands=()=>page.evaluate('sent.filter(x=>x!=="/pi")');
  const before=await commands();
  assert.equal(await page.evaluate('document.querySelector(".undo span")?.innerText'),label);
  await page.click('Отменить изменение');
  await page.until('!document.querySelector(".undo")','one-step undo consumed');
  assert.deepEqual(await commands(),before);
}

async function checkTabRename(page,savedOrder,saved){
  const setName=value=>page.evaluate('(()=>{const input=document.querySelector(".tab-rename input");input.value='+JSON.stringify(value)+';input.dispatchEvent(new Event("input"))})()');
  const filter=value=>page.evaluate('(()=>{const s=document.querySelector(".filters select");s.value='+JSON.stringify(value)+';s.dispatchEvent(new Event("change"))})()');
  await filter('widget');
  await page.shows('Элементы · 1 из 3');
  await page.click('Переименовать вкладку');
  await page.until('document.querySelectorAll(".tab-rename li").length===2','include filtered rows');
  await setName('Балкон');
  await page.shows('Вкладка с таким названием уже есть.');
  assert.ok(await page.evaluate('document.querySelector(".tab-rename .primary").disabled'));
  await setName('Зал');
  await page.evaluate('document.querySelector(".tab-rename .actions button").click()');
  await page.until('!document.querySelector(".tab-rename")','cancel rename');
  assert.deepEqual(await savedOrder(),saved);
  await page.click('Переименовать вкладку');
  await setName('Зал');
  for(const width of [320,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".tab-rename[open],.tab-rename ul")].every(n=>n.scrollWidth<=n.clientWidth)'));
  }
  await page.click('Предпросмотр панели');
  await page.until('document.querySelector(".tab-rename dialog[open] .panel h2")?.innerText==="Зал"','new name in place');
  await page.click('Исходная панель');
  await page.until('document.querySelector(".tab-rename dialog[open] .panel h2")?.innerText==="Дом"','current local presentation');
  await page.click('Закрыть');
  assert.deepEqual(await savedOrder(),saved);
  await page.evaluate('window.writeSetting=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error("quota")}');
  await page.click('Применить в браузере');
  await page.shows('Не удалось сохранить изменения в браузере.');
  assert.deepEqual(await savedOrder(),saved);
  await page.evaluate('Storage.prototype.setItem=window.writeSetting;delete window.writeSetting');
  await page.click('Применить в браузере');
  await page.shows('Вкладка · Зал');
  await undoLocal(page,'Переименование вкладки');
  await page.shows('Вкладка · Дом');
  assert.deepEqual(await savedOrder(),saved);
  await page.click('Переименовать вкладку');
  await setName('Зал');
  await page.click('Применить в браузере');
  await page.shows('Вкладка · Зал');
  await filter('all');
  await page.shows('Элементы · 2 из 3');
  const result=await savedOrder();
  assert.deepEqual(result.ids,saved.ids);
  assert.deepEqual(result.pages,['Зал','Балкон']);
  assert.deepEqual(result.fields.filter(f=>f.page==='Зал').map(f=>f.id).sort(),['b','hidden']);
  await page.evaluate('document.querySelector("header .menu-toggle").click()');
  assert.deepEqual(await menuLabels(page),['Все вкладки','Зал','Балкон']);
  await closeDrawer(page);
  console.log('LAN tab rename passed: filters, collision, cancel, comparison, positions and active selection');
}

async function checkTabMove(page,savedOrder){
  const before=await savedOrder();
  const commands=()=>page.evaluate('sent.filter(x=>x!=="/pi")');
  const sent=await commands();
  const set=(selector,value,event='input')=>page.evaluate('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event('+JSON.stringify(event)+'))})()');
  const choose=value=>set('.tab-move select',value,'change');
  const checked=()=>page.evaluate('[...document.querySelectorAll(".pick input:checked")].map(i=>i.value)');
  await page.click('Выбрать элементы');
  await page.click('Выбрать видимые');
  assert.deepEqual(await checked(),['a']);
  await chooseTab(page,'Зал');
  await page.shows('вне списка 1');
  await set('.local-config input[type=search]','hidden');
  await page.click('Выбрать видимые');
  assert.deepEqual(await checked(),['hidden']);
  await page.click('Сбросить фильтры');
  assert.deepEqual((await checked()).sort(),['a','hidden']);
  await page.click('Перенести на вкладку');
  assert.ok(await page.evaluate('document.querySelector(".tab-move .primary").disabled'));
  await choose('Зал');
  await page.shows('Уже на этой вкладке · 1');
  await page.evaluate('document.querySelector(".tab-move .actions button").click()');
  await page.until('!document.querySelector(".tab-move")','cancel move');
  assert.deepEqual(await savedOrder(),before);
  assert.deepEqual((await checked()).sort(),['a','hidden']);
  await page.click('Перенести на вкладку');
  await page.evaluate('(()=>{const select=document.querySelector(".tab-move select");select.selectedIndex=1;select.dispatchEvent(new Event("change"))})()');
  await set('.tab-move input','Балкон');
  await page.shows('Вкладка с таким названием уже есть.');
  await set('.tab-move input','Двор');
  await page.shows('Будут перенесены · 2');
  for(const width of [320,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".tab-move[open],.tab-move ul,.local-config")].every(n=>n.scrollWidth<=n.clientWidth)'));
  }
  await page.click('Предпросмотр панели');
  const titles=()=>page.evaluate('[...document.querySelectorAll(".tab-move dialog[open] .panel h2")].map(n=>n.innerText)');
  assert.deepEqual(await titles(),['Зал','Двор']);
  await page.click('Исходная панель');
  assert.deepEqual(await titles(),['Зал','Балкон']);
  await page.click('Закрыть');
  assert.deepEqual(await savedOrder(),before);
  await page.click('Применить в браузере');
  await page.shows('Вкладка · Двор');
  await page.shows('Элементы · 2 из 3');
  assert.deepEqual((await savedOrder()).ids,before.ids);
  assert.equal((await savedOrder()).fields.find(f=>f.id==='a').descr,'Датчик <1>');
  const prior=await savedOrder();
  await page.click('Выбрать элементы');
  assert.ok(await page.evaluate('!document.querySelector(".undo")'));
  await page.click('Выбрать видимые');
  await page.click('Перенести на вкладку');
  await choose('Двор');
  await page.shows('Все выбранные элементы уже на этой вкладке.');
  await choose('Зал');
  await page.click('Применить в браузере');
  await page.shows('Вкладка · Зал');
  await page.shows('Элементы · 3 из 3');
  await page.click('Панель');
  await page.until('document.querySelectorAll(".dashboard-grid .widget strong").length===2','merged widgets');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".dashboard-grid .widget strong")].map(n=>n.innerText.trim()).sort()'),['23','44']);
  assert.deepEqual(await commands(),sent);
  await undoLocal(page,'Перенос элементов');
  assert.deepEqual(await savedOrder(),prior);
  await page.until('document.querySelector(".dashboard-grid .panel h2")?.innerText==="Двор"&&document.querySelector(".dashboard-grid .widget strong")?.innerText.trim()==="23"','undo from dashboard restores selected tab and data');
  await page.click('Конфигуратор');
  await page.shows('Вкладка · Двор');
  await page.shows('Элементы · 2 из 3');
  console.log('LAN multi-select passed: filters, tab switch, preview, cancel, new and existing target, bindings and reload');
}

async function checkLocalScenario(page){
  const state=()=>page.evaluate('JSON.stringify([localStorage,sessionStorage,sent.filter(x=>x!=="/pi")])');
  const before=await state();
  const load=text=>page.evaluate(`(()=>{
    const input=document.querySelector('.local-scenario input[type=file]');
    const files=new DataTransfer();
    files.items.add(new File([${JSON.stringify(text)}],'scenario.txt',{type:'text/plain'}));
    input.files=files.files;
    input.dispatchEvent(new Event('change'));
  })()`);
  const selection=()=>page.evaluate('(()=>{const t=document.querySelector(".local-scenario textarea");return [t.value.slice(t.selectionStart,t.selectionEnd),t.selectionStart,t.readOnly]})()');
  const search=value=>page.evaluate('(()=>{const s=document.querySelector(".local-scenario input[type=search]");s.value='+JSON.stringify(value)+';s.dispatchEvent(new Event("input"))})()');
  const code='# 🌡️ ignored\nif onStart then b=1\nif remote then hidden=a\nif a then b.pulse(a)\nif b then log("omit-this-value")';
  await page.click('Сценарий');
  await page.shows('Открыть scenario.txt');
  await load(code.replaceAll('\n','\r\n'));
  await page.shows('Вне ESP · 1');
  await page.shows('На ESP · 3');
  await page.shows('Событий · 1');
  const entries=()=>page.evaluate('[...document.querySelectorAll(".local-scenario .binding")].map(n=>n.innerText)');
  const all=await entries();
  assert.equal(all.length,5);
  assert.ok(all[0].includes('remote')&&all.some(row=>row.includes('без виджета')));
  assert.ok(!/ignored|pulse|omit-this|log/.test(all.join('')));
  for(const width of [320,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:730,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".local-scenario[open],.local-scenario .body,.local-scenario .list")].every(n=>n.scrollWidth<=n.clientWidth)'));
  }
  await search('Датчик');
  assert.equal((await entries()).length,1);
  await page.evaluate('document.querySelector(".local-scenario .binding").click()');
  assert.deepEqual(await selection(),['a',code.indexOf('=a')+1,true]);
  await page.evaluate('document.querySelector(".local-scenario .nav button:last-child").click()');
  assert.deepEqual(await selection(),['a',code.indexOf('if a')+3,true]);
  await search('');
  await page.evaluate('(()=>{const s=document.querySelector(".local-scenario select");s.value="unknown";s.dispatchEvent(new Event("change"))})()');
  assert.deepEqual(await entries(),[all[0]]);
  await page.evaluate('document.querySelector(".local-scenario .unknown").click()');
  assert.deepEqual(await selection(),['remote',code.indexOf('remote'),true]);
  const openCopy=async()=>{
    await page.click('Заменить ID');
    await page.shows('Замена ID в копии');
    assert.equal(await page.evaluate('document.querySelector(".scenario-copy select").value'),'remote');
    assert.ok(await page.evaluate('document.querySelector(".scenario-copy .primary").disabled'));
  };
  const closeCopy=async()=>{
    await page.evaluate('document.querySelector(".scenario-copy .actions button").click()');
    await page.until('!document.querySelector(".scenario-copy")','closed scenario copy');
  };
  const choose=(index,value)=>page.evaluate('(()=>{const s=document.querySelectorAll(".scenario-copy select")['+index+'];s.value='+JSON.stringify(value)+';s.dispatchEvent(new Event("change"))})()');
  await openCopy();
  await choose(1,'hidden');
  await closeCopy();
  await openCopy();
  await choose(1,'a');
  await choose(0,'a');
  assert.equal(await page.evaluate('document.querySelectorAll(".scenario-copy select")[1].value'),'');
  await choose(1,'hidden');
  await page.click('Сравнить');
  await page.shows('Изменено строк · 2');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".scenario-copy .after code")].map(n=>n.textContent)'),['if a then hidden=hidden','if hidden then b.pulse(hidden)']);
  await page.evaluate('document.querySelector(".scenario-copy .actions button:nth-child(2)").click()');
  await page.evaluate('document.querySelectorAll(".scenario-copy .pair button")[1].click()');
  assert.equal(await page.evaluate('document.querySelectorAll(".scenario-copy select")[1].value'),'');
  await page.click('Сравнить');
  await page.shows('Ссылки на разные элементы объединятся');
  for(const width of [320,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:730,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".scenario-copy[open],.scenario-copy .content,.scenario-copy .actions")].every(n=>n.scrollWidth<=n.clientWidth)'));
  }
  const copy=await page.evaluate(`(async()=>{
    const click=HTMLAnchorElement.prototype.click;
    let download;
    HTMLAnchorElement.prototype.click=function(){download=fetch(this.href).then(async r=>({text:await r.text(),name:this.download}))};
    try{document.querySelector('.scenario-copy .download').click();return await download}
    finally{HTMLAnchorElement.prototype.click=click}
  })()`);
  assert.deepEqual(copy,{name:'scenario-edited.txt',text:code.replace('remote','a').replaceAll('\n','\r\n')});
  await closeCopy();
  assert.equal(await page.evaluate('document.querySelector(".local-scenario textarea").value'),code);
  await load('if a then b=1\nif b hidden=2');
  await page.shows('Проверка остановлена.');
  assert.ok(await page.evaluate('document.querySelector(".local-scenario .replace").disabled'));
  await page.evaluate('document.querySelector(".local-scenario .issues button").click()');
  assert.equal((await selection())[0],'hidden');
  const scenarioAction=selector=>page.evaluate('document.querySelector(".local-scenario '+selector+'").click()');
  const compareReady=()=>page.until('document.querySelector(".local-scenario .compare")?.disabled===false','draft reviewed');
  const setDraft=async text=>{
    await page.evaluate('(()=>{const t=document.querySelector(".local-scenario textarea");t.focus();t.select()})()');
    await page.command('Input.insertText',{text});
  };
  const discard=accept=>page.evaluate('(()=>{const old=window.confirm;let asked=false;try{window.confirm=()=>{asked=true;return '+accept+'};document.querySelector(".local-scenario .discard").click();return asked}finally{window.confirm=old}})()');
  await scenarioAction('.edit');
  await page.shows('Черновик сценария');
  assert.ok(await page.evaluate('!document.querySelector(".local-scenario .verify")'));
  assert.ok(await page.evaluate('document.querySelector(".local-scenario .compare").disabled'));
  await scenarioAction('.issues button');
  assert.deepEqual(await selection(),['hidden','if a then b=1\nif b '.length,false]);
  await page.command('Input.insertText',{text:'then hidden'});
  await compareReady();
  await page.shows('Ошибок разбора нет');
  const repaired='if a then b=1\nif b then hidden=2';
  const editorValue=()=>page.evaluate('document.querySelector(".local-scenario textarea").value');
  assert.equal(await editorValue(),repaired);
  const unloadBlocked=()=>page.evaluate('!window.dispatchEvent(new Event("beforeunload",{cancelable:true}))');
  assert.ok(await unloadBlocked());
  await page.command('Input.dispatchKeyEvent',{type:'keyDown',key:'z',code:'KeyZ',windowsVirtualKeyCode:90,modifiers:2});
  await page.command('Input.dispatchKeyEvent',{type:'keyUp',key:'z',code:'KeyZ',windowsVirtualKeyCode:90,modifiers:2});
  assert.equal(await editorValue(),'if a then b=1\nif b hidden=2');
  assert.equal(await unloadBlocked(),false);
  await setDraft('if a then b=1\nif b then');
  assert.ok(await page.evaluate('document.querySelector(".local-scenario .compare").disabled'));
  await page.shows('Проверка остановлена.');
  await setDraft(repaired+'\nif remote then a=1');
  await compareReady();
  await page.shows('Вне ESP · 1');
  for(const width of [320,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:730,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".local-scenario[open],.local-scenario .body,.local-scenario .intro")].every(n=>n.scrollWidth<=n.clientWidth)'));
  }
  await scenarioAction('.compare');
  await page.shows('Сравнение с исходником');
  await page.shows('Проверьте сетевые привязки.');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".scenario-copy code")].map(n=>n.textContent)'),['if b hidden=2','if b then hidden=2\nif remote then a=1']);
  await closeCopy();
  assert.equal(await discard(false),true);
  assert.equal(await editorValue(),repaired+'\nif remote then a=1');
  assert.equal(await discard(true),true);
  assert.equal(await editorValue(),'if a then b=1\nif b hidden=2');
  assert.equal((await selection())[2],true);
  assert.equal(await unloadBlocked(),false);
  await load('bad\0text');
  await page.shows('Выберите текстовый файл сценария');
  assert.ok(await page.evaluate('!document.querySelector(".local-scenario textarea")'));
  await load('');
  await page.shows('Файл сценария пуст.');
  await scenarioAction('.edit');
  assert.equal(await discard(false),false);
  await page.click('Закрыть');
  await page.until('!document.querySelector(".local-scenario")','scenario closed');
  await page.click('Сценарий');
  await page.shows('Открыть scenario.txt');
  assert.ok(await page.evaluate('!document.querySelector(".local-scenario textarea,.local-scenario .summary")'));
  await page.click('Создать сценарий');
  await setDraft('if onStart then log("<b>текст</b>")');
  await compareReady();
  await scenarioAction('.compare');
  await page.shows('Добавлено');
  assert.ok(await page.evaluate('!document.querySelector(".scenario-copy .before,.scenario-copy b")'));
  assert.equal(await page.evaluate('document.querySelector(".scenario-copy .after code").textContent'),'if onStart then log("<b>текст</b>")');
  await closeCopy();
  assert.equal(await discard(true),true);
  assert.ok(await page.evaluate('!document.querySelector(".local-scenario textarea")'));
  await page.click('Закрыть');
  await page.until('!document.querySelector(".local-scenario")','scenario cleared');
  assert.equal(await state(),before);
  console.log('LAN scenario passed: references, copy, create, repair, live diagnostics, comparison, discard, no writes or requests');
}

async function checkConfigCopy(page){
  const state=()=>page.evaluate('JSON.stringify([localStorage,sessionStorage,sent.filter(c=>c!=="/pi")])');
  const before=await state();
  const config=['a','b','hidden'].map(id=>({id,subtype:'Variable',page:'Дом',descr:id.toUpperCase(),
    widget:id==='hidden'?'nil':'text',order:id==='b'?1:9,unknown:{nested:'omit-me'}}));
  const load=(content,layout=false)=>page.evaluate(`(()=>{
    const input=document.querySelector('${layout?".layout-copy":".config-copy"} input[type=file]');
    const files=new DataTransfer();
    files.items.add(new File([${JSON.stringify(JSON.stringify(content))}],'input.json',{type:'application/json'}));
    input.files=files.files;
    input.dispatchEvent(new Event('change'));
  })()`);
  const download=(layout=false)=>page.evaluate(`(async()=>{
    const click=HTMLAnchorElement.prototype.click;
    let download;
    HTMLAnchorElement.prototype.click=function(){
      download=fetch(this.href).then(async r=>({data:await r.json(),name:this.download}));
    };
    try{
      document.querySelector('${layout?".save-layout":".config-copy .footer > button"}').click();
      return await download;
    }finally{HTMLAnchorElement.prototype.click=click}
  })()`);
  const change=(selector,value)=>page.evaluate(`(()=>{
    const field=document.querySelector('.config-copy '+${JSON.stringify(selector)});
    if(field.tagName==='SELECT')field.selectedIndex=${JSON.stringify(value)};
    else field.value=${JSON.stringify(value)};
    field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input'));
  })()`);
  await page.click('Копия JSON');
  await load(config.slice(1));
  await page.shows('Файл не совпадает с конфигурацией ESP.');
  assert.ok(await page.evaluate('!document.querySelector(".config-copy .footer")'));
  await load(config);
  await page.shows('Элементы config.json');
  assert.ok(await page.evaluate('document.querySelector(".config-copy input[type=checkbox]").checked'));
  assert.ok(await page.evaluate('!document.querySelector(".config-copy").innerText.includes("omit-me")'));
  const result=await download();
  assert.equal(result.name,'config-edited.json');
  assert.deepEqual(result.data.map(row=>row.id),['a','b','hidden']);
  assert.deepEqual(result.data.map(row=>row.page),['Двор','Зал','Двор']);
  assert.equal(result.data[0].descr,'Датчик <1>');
  assert.equal(result.data[0].order,1);
  assert.ok(result.data.every(row=>row.unknown.nested==='omit-me'));
  const settings={id:'TEST',mqttPrefix:'/Temp'};
  const templates=[{widget:'anydata',name:'text'}];
  const layout=makeLayout(config,templates,settings).map(row=>({...row,extension:{value:'local-only'}}));
  await load([{...layout[0],topic:'/other/TEST/b'},layout[1]],true);
  await page.shows('Раскладка не совпадает с панелью ESP.');
  assert.ok(await page.evaluate('!document.querySelector(".save-layout")'));
  await load(layout,true);
  await page.shows('Скачать layout-edited.json');
  assert.ok(await page.evaluate('!document.querySelector(".config-copy").innerText.includes("local-only")'));
  for(const width of [320,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".config-copy[open],.layout-copy,.config-copy .body")].every(n=>n.scrollWidth<=n.clientWidth)'));
  }
  const edited=await download(true);
  assert.equal(edited.name,'layout-edited.json');
  assert.deepEqual(edited.data,makeLayout(result.data,templates,settings,layout).map(row=>({...row,extension:{value:'local-only'}})));
  await page.click('Предпросмотр панели');
  const titles=()=>page.evaluate('[...document.querySelectorAll(".config-copy dialog[open] .panel h2")].map(n=>n.innerText)');
  assert.deepEqual(await titles(),['Двор','Зал']);
  await page.click('Исходная панель');
  assert.deepEqual(await titles(),['Дом']);
  await page.evaluate('document.querySelector(".config-copy dialog[open] .heading button").click()');
  await page.until('!document.querySelector(".config-copy dialog[open]")','layout preview closed');
  await page.evaluate('document.querySelector(".config-copy input[type=checkbox]").click()');
  const keep=await download(true);
  assert.deepEqual(keep.data.map(row=>row.w),[1,9]);
  assert.deepEqual(keep.data.map(row=>row.order),[0,1]);
  await load([layout[0]],true);
  await page.shows('Раскладка не совпадает с панелью ESP.');
  assert.ok(await page.evaluate('!document.querySelector(".save-layout")'));
  console.log('LAN layout copy passed: validation, preview, synchronized weight and index updates, untouched extensions');
  const catalog=[{num:0,name:'Выберите'},{header:'Тест'},{...config[0],num:1,name:'Первый'},{...config[0],num:2,name:'Второй'}];
  await load(catalog);
  await page.shows('Шаблоны items.json');
  await change('select',1);
  await change('label:nth-of-type(2) select',2);
  await change('.fields label:last-child input','bad');
  await page.shows('Укажите числовой порядок');
  assert.ok(await page.evaluate('document.querySelector(".config-copy .footer > button").disabled'));
  await change('.fields label:last-child input','-2,5');
  await change('.fields label:first-child input','Шаблон 2');
  await page.shows('Изменений · 3');
  for(const width of [320,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".config-copy[open],.config-copy .body")].every(n=>n.scrollWidth<=n.clientWidth)'));
  }
  await page.click('Изменений · 3');
  await page.until('document.activeElement?.innerText==="Что изменится"','review changes');
  const copy=await download();
  assert.equal(copy.name,'items-edited.json');
  assert.deepEqual(copy.data.slice(0,3),catalog.slice(0,3));
  assert.deepEqual(copy.data[3],{...catalog[3],order:-2.5,descr:'Шаблон 2',page:'Двор'});
  await page.click('Сбросить шаблон');
  await page.shows('Нет изменений для скачивания.');
  await page.click('Закрыть');
  await page.until('!document.querySelector(".config-copy")','close file editor');
  assert.equal(await state(),before);
  console.log('LAN file copies passed: source match, hidden order, catalog duplicate IDs, explicit selection, no storage or network writes');
}

async function checkViewFile(page,savedOrder){
  const state=()=>page.evaluate('JSON.stringify([localStorage,sessionStorage,sent.filter(x=>x!=="/pi")])');
  const before=await state();
  const sendFile=async(content)=>{
    await page.evaluate(`(()=>{
      const input=document.querySelector('.view-file input');
      const files=new DataTransfer();
      files.items.add(new File([${JSON.stringify(content)}],'panel.json',{type:'application/json'}));
      input.files=files.files;
      input.dispatchEvent(new Event('change'));
    })()`);
  };
  const cancel=async()=>{
    await page.evaluate('document.querySelector(".view-file .actions button").click()');
    await page.until('!document.querySelector(".view-file")','cancel file');
  };
  await page.click('Файл вида панели');
  // Capture the browser-generated Blob without leaving a download on the host.
  const file=await page.evaluate(`(async()=>{
    const click=HTMLAnchorElement.prototype.click;
    let download;
    HTMLAnchorElement.prototype.click=function(){
      download=fetch(this.href).then(async r=>({text:await r.text(),name:this.download}));
    };
    try{
      document.querySelector('.view-file > button').click();
      return await download;
    }finally{HTMLAnchorElement.prototype.click=click}
  })()`);
  assert.equal(file.name,'iotmanager-view-TEST.json');
  assert.doesNotMatch(file.text,/omit-this|local-fixture|192\.168|\/Temp|status|settin|password/);
  const data=JSON.parse(file.text);
  assert.equal(data.items.length,3);
  assert.deepEqual(data.tabs,['Зал','Двор']);
  await sendFile(file.text);
  await page.shows('Этот вид уже используется.');
  await cancel();
  assert.equal(await state(),before);
  await page.click('Вернуть вид ESP');
  await page.shows('Элементы · 3 из 3');
  const reset=await state();
  await page.click('Файл вида панели');
  await sendFile(JSON.stringify({...data,controller:'other'}));
  await page.shows('Файл создан для другого контроллера.');
  assert.ok(await page.evaluate('!document.querySelector(".view-file .primary")'));
  await sendFile(file.text);
  await page.shows('Элементов с изменениями');
  assert.ok(await page.evaluate('document.querySelector(".view-file ol").innerText.includes("без виджета")'));
  for(const width of [320,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".view-file[open],.view-file ol")].every(n=>n.scrollWidth<=n.clientWidth)'));
  }
  await page.click('Предпросмотр панели');
  const headings=()=>page.evaluate('[...document.querySelectorAll(".view-file dialog[open] .panel h2")].map(h=>h.innerText)');
  assert.deepEqual(await headings(),['Зал','Двор']);
  await page.click('Исходная панель');
  assert.deepEqual(await headings(),['Дом']);
  await page.click('Закрыть');
  await cancel();
  assert.equal(await state(),reset);
  await page.click('Файл вида панели');
  await sendFile(file.text);
  await page.shows('Элементов с изменениями');
  await page.click('Применить в браузере');
  await page.shows('Импорт вида');
  assert.deepEqual((await savedOrder()).ids,data.order);
  assert.deepEqual((await savedOrder()).pages,data.tabs);
  assert.equal(await page.evaluate('document.querySelector(".local-config li strong").innerText'),'Датчик <1>');
  await undoLocal(page,'Импорт вида');
  assert.equal(await state(),reset);
  await page.click('Файл вида панели');
  await sendFile(file.text);
  await page.shows('Элементов с изменениями');
  const key='iotm.order.v1.'+JSON.stringify(['esp','/Temp/TEST']);
  await page.evaluate('localStorage.setItem('+JSON.stringify(key)+',JSON.stringify(["hidden"]))');
  await page.click('Применить в браузере');
  await page.shows('Вид изменён в другом окне.');
  assert.deepEqual(await savedOrder(),['hidden']);
  await cancel();
  await page.evaluate('localStorage.removeItem('+JSON.stringify(key)+')');
  assert.equal(await state(),reset);
  await page.click('Файл вида панели');
  await sendFile(file.text);
  await page.shows('Элементов с изменениями');
  await page.click('Применить в браузере');
  await page.shows('Импорт вида');
  assert.deepEqual(JSON.parse(await state()).slice(1),JSON.parse(before).slice(1));
  console.log('LAN view JSON passed: scoped export, compatible file, validation, comparison, cancel, apply and undo');
}

async function checkCaptionDraft(page){
  const setField=(name,value)=>page.evaluate(`(()=>{
    const el=document.querySelector('.captions input[aria-label="'+${JSON.stringify(name)}+' a"]');
    el.value=${JSON.stringify(value)};
    el.dispatchEvent(new Event('input'));
  })()`);
  const before=await page.evaluate('sent.filter(x=>x!=="/pi")');
  await page.click('Черновик панели');
  await page.click('Названия и вкладки');
  await setField('Название','  Датчик');
  await page.shows('Проверьте названия и вкладки');
  assert.ok(await page.evaluate('document.querySelector(".order-draft .primary").disabled'));
  await setField('Название','Датчик <1>');
  await setField('Вкладка','Балкон');
  await page.shows('Изменено · 1 из 3');
  for(const width of [360,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".order-draft[open],.order-draft .body")].every(el=>el.scrollWidth<=el.clientWidth)'));
  }
  await page.click('Предпросмотр панели');
  await page.until('[...document.querySelectorAll(".order-draft dialog[open] .panel")].some(p=>p.innerText.includes("Балкон")&&p.innerText.includes("Датчик <1>"))','caption in new tab');
  await page.click('Исходная панель');
  assert.ok(await page.evaluate('!document.querySelector(".order-draft dialog[open]").innerText.includes("Балкон")'));
  await page.click('Закрыть');
  await page.click('Применить в браузере');
  await page.until('document.querySelector(".local-config li strong")?.innerText==="Датчик <1>"','applied name');
  assert.deepEqual(await page.evaluate('sent.filter(x=>x!=="/pi")'),before);
  await page.click('Панель');
  await page.until('[...document.querySelectorAll(".dashboard-grid .panel")].some(p=>p.innerText.includes("Балкон")&&p.innerText.includes("Датчик <1>")&&p.innerText.includes("23"))','dashboard binding preserved');
  await checkTabMenu(page,'Дом','B');
  await checkPageOrder(page,['Балкон','Дом']);
  await undoLocal(page,'Порядок вкладок');
  await page.until('document.querySelector(".dashboard-grid .panel h2")?.innerText==="Балкон"','undo legacy tab sort');
  await checkPageOrder(page,['Балкон','Дом']);
  assert.deepEqual(await page.evaluate('sent.filter(x=>x!=="/pi")'),before);
  await chooseTab(page,'Дом');
  await page.click('Конфигуратор');
  await page.shows('Вкладка · Дом');
  await page.shows('Элементы · 2 из 3');
  await page.evaluate('document.querySelector("header .menu-toggle").click()');
  assert.deepEqual(await menuLabels(page),['Все вкладки','Дом','Балкон']);
  await closeDrawer(page);
  await page.click('Черновик панели');
  await page.click('Предпросмотр панели');
  await page.until('document.querySelector(".order-draft dialog[open] .panel h2")?.innerText==="Дом"','draft preview respects page order');
  await page.click('Закрыть');
  await page.evaluate('document.querySelector(".order-draft .heading button").click()');
  await page.until('!document.querySelector(".order-draft")','unchanged tab preview');
  const afterRead=await page.evaluate('sent.filter(x=>x!=="/pi")');
  const savedOrder=()=>page.evaluate('JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("iotm.order.v1."))))');
  const saved=await savedOrder();
  await checkTabOrder(page,['b','hidden']);
  assert.deepEqual(await savedOrder(),{...saved,ids:['a','hidden','b']});
  await page.click('Порядок элементов');
  await page.click('Сбросить');
  assert.deepEqual(await savedOrder(),saved);
  await checkTabRename(page,savedOrder,saved);
  await page.click('Панель');
  await page.until('document.querySelector(".dashboard-grid .panel h2")?.innerText==="Зал"&&document.querySelector(".dashboard-grid .widget strong")?.innerText.trim()==="44"','renamed tab binding');
  await chooseTab(page,'Балкон');
  await page.click('Конфигуратор');
  await page.shows('Вкладка · Балкон');
  const afterRenameRead=await page.evaluate('sent.filter(x=>x!=="/pi")');
  assert.deepEqual(afterRenameRead,[...afterRead,'/config']);
  assert.ok(await page.evaluate('!document.querySelector(".local-config .arrange")'));
  await page.shows('Элементы · 1 из 3');
  assert.equal(await page.evaluate('document.querySelector(".local-config li strong").innerText'),'Датчик <1>');
  await page.click('Панель');
  await page.until('document.querySelector(".dashboard-grid .widget strong")?.innerText.trim()==="23"','selected tab data');
  assert.equal(await page.evaluate('document.querySelectorAll(".dashboard-grid .panel").length'),1);
  assert.deepEqual(await page.evaluate('sent.filter(x=>x!=="/pi")'),afterRenameRead);
  await page.click('Конфигуратор');
  await page.shows('Вкладка · Балкон');
  await page.click('Черновик панели');
  await page.shows('Вкладка «Балкон»');
  assert.equal(await page.evaluate('document.querySelectorAll(".order-draft .entry").length'),1);
  await page.click('Названия и вкладки');
  await setField('Вкладка','Двор');
  assert.equal(await page.evaluate('document.querySelectorAll(".order-draft .entry").length'),1);
  await page.click('Предпросмотр панели');
  await page.until('[...document.querySelectorAll(".order-draft dialog[open] .panel")].some(p=>p.innerText.includes("Двор"))','edited tab preview');
  await page.click('Закрыть');
  await page.evaluate('document.querySelector(".order-draft .heading button").click()');
  await page.until('!document.querySelector(".order-draft")','cancel tab edit');
  await page.shows('Вкладка · Балкон');
  await checkTabMove(page,savedOrder);
  await checkLocalScenario(page);
  await checkConfigCopy(page);
  await page.shows('Вернуть вид ESP');
  await page.evaluate('window.confirm=()=>true');
  const beforeReset=await savedOrder();
  await page.click('Вернуть вид ESP');
  await page.shows('Элементы · 3 из 3');
  await undoLocal(page,'Сброс вида');
  assert.deepEqual(await savedOrder(),beforeReset);
  await page.shows('Вкладка · Двор');
  await page.shows('Элементы · 2 из 3');
  await checkViewFile(page,savedOrder);
  await page.click('Вернуть вид ESP');
  await page.until('document.querySelector(".local-config li strong")?.innerText==="B"','restored ESP view');
  await page.shows('Элементы · 3 из 3');
  assert.ok(await page.evaluate('!JSON.stringify(localStorage).includes("Балкон")&&!JSON.stringify(localStorage).includes("Зал")'));
  assert.ok(await page.evaluate('!document.querySelector(".filters span")'));
  console.log('LAN captions passed: validation, comparison, shared names and tabs, value binding, refresh and reset');
}

async function checkDisplayOrder(browser,url) {
  const page=await browser.page(url);
  const settings={id:'TEST',mqttPrefix:'/Temp'};
  const widgets=[{name:'text',widget:'anydata'}];
  const config=['a','b','hidden'].map(id=>({id,subtype:'Variable',type:'Reading',page:'Дом',descr:id.toUpperCase(),
    widget:id==='hidden'?'nil':'text'}));
  const frames={
    '/txinfo':{txresp:{revision:1}},'/params':{params:{}},'/':{layout:makeLayout(config,widgets,settings)},
    '/config':{itemsj:[{id:'var',subtype:'Variable',type:'Reading'}],widget:widgets,config,scenar:' ',settin:settings}
  };
  // Only the synthetic Web Lab page uses these in-memory frames.
  function fixture(frames) {
    window.sent=[];
    window.connections=[];
    window.WebSocket=class {
      constructor(url){window.simulateClose=()=>{this.readyState=3;this.onclose({code:1006})};window.connections.push(url);queueMicrotask(()=>{this.readyState=1;this.onopen()})}
      send(message){
        const command=message.split('|')[0];
        window.sent.push(command);
        if(frames.requireLogin&&command==='/auth'){
          this.authorized=Boolean(window.allowLogin);
          queueMicrotask(()=>this.onmessage({data:this.authorized?'/authok|':'/authfail|'}));
          return;
        }
        if(command==='/scncheck'){
          const [,id,config,base,target,...payload]=message.split('|');
          if(!this.authorized||![config,base,target].every(s=>/^[a-f0-9]{64}$/.test(s)))return;
          window.previewText=payload.join('|');
          const respond=()=>this.onmessage({data:'/scncheck|'+id+'|'+window.previewReply});
          if(window.delayPreview)window.releasePreview=respond;
          else queueMicrotask(respond);
          return;
        }
        if(frames.requireLogin&&command==='/config'&&this.authorized&&window.allowPreview)
          queueMicrotask(()=>this.onmessage({data:'/scncap|1'}));
        if(frames.requireLogin&&command==='/config'&&!this.authorized){
          queueMicrotask(()=>this.onmessage({data:'/authreq|'}));
          return;
        }
        if(command==='/params'){
          for(const value of [{a:23},{b:44}]){
            const data=new TextEncoder().encode('params|0012|'+JSON.stringify(value));
            queueMicrotask(()=>this.onmessage({data:data.buffer}));
          }
          return;
        }
        for(const [key,original] of Object.entries(frames[command]||{})){
          const value=key==='scenar'&&window.testScenario!==undefined?window.testScenario:original;
          if(key==='scenar'&&value===null)continue;
          const data=new TextEncoder().encode(key+'|0012|'+(key==='scenar'?value:JSON.stringify(value)));
          if(command==='/config'&&key==='settin'&&window.holdSettings){
            window.releaseSettings=()=>{window.holdSettings=false;this.onmessage({data:data.buffer})};
          }else queueMicrotask(()=>this.onmessage({data:data.buffer}));
        }
      }
      close(){this.readyState=3}
    };
  }
  await page.command('Page.enable');
  await page.command('Page.addScriptToEvaluateOnNewDocument',{source:'('+fixture.toString()+')('+JSON.stringify(frames)+')'});
  const lan={...frames,requireLogin:true,'/config':{
    ...frames['/config'],settin:{...settings,privateField:'omit-this-setting'},
    config:config.map(item=>({...item,order:item.id==='b'?1:9,other:'omit-this-modifier'})),
    scenar:'omit-this-scenario'
  },'/':{layout:[
    {...frames['/'].layout[0],w:9,order:1},
    {...frames['/'].layout[1],w:1,order:0}
  ]}};
  const script=await page.command('Page.addScriptToEvaluateOnNewDocument',{source:'('+fixture.toString()+')('+JSON.stringify(lan)+')'});
  await page.command('Page.reload');
  await page.until('window.connections?.length===0','no automatic controller requests');
  await page.click('Локальная сеть');
  await page.evaluate(`(()=>{const host=document.querySelector('form input');host.value='192.168.1.100';host.dispatchEvent(new Event('input'))})()`);
  await page.click('Открыть панель');
  await page.until('document.querySelector(".dashboard-grid .widget span")?.innerText==="B"','LAN order');
  assert.deepEqual(await page.evaluate('connections'),['ws://192.168.1.100:81']);
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".dashboard-grid .widget strong")].map(n=>n.innerText.trim())'),['44','23']);
  assert.ok(await page.evaluate('document.documentElement.scrollWidth<=innerWidth'));
  await page.shows('ESP · Подключено');
  assert.ok(await page.evaluate('document.querySelector("#connection-settings").hidden'));
  for(const width of [320,360,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:640,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('document.documentElement.scrollWidth<=innerWidth&&document.querySelector(".dashboard-grid .widget").getBoundingClientRect().bottom<=innerHeight'));
  }
  await page.click('Подключение');
  await page.shows('IP контроллера');
  await page.click('Подключение');
  assert.ok(await page.evaluate('document.querySelector("#connection-settings").hidden'));
  await chooseTab(page,'Дом');
  await checkTabOrder(page,['b','a']);
  await page.click('Порядок элементов');
  await page.until('document.querySelector("dialog[open] li")','reopened order editor');
  // The previous close event can arrive after showModal() on the same dialog.
  assert.ok(await page.evaluate(`(async()=>{
    const dialog=document.querySelector('dialog[open]');
    const closed=new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
    dialog.close();
    document.querySelector('.arrange').click();
    await closed;
    await Promise.resolve();
    return dialog.open&&!!dialog.querySelector('li');
  })()`),'delayed close must preserve the new edit');
  await page.click('Сбросить');
  await page.until('document.querySelector(".dashboard-grid .widget span")?.innerText==="B"','LAN reset');
  await undoLocal(page,'Порядок элементов');
  await page.until('document.querySelector(".dashboard-grid .widget span")?.innerText==="A"','undo item reset');
  await page.click('Порядок элементов');
  await page.click('Сбросить');
  await chooseTab(page,'Все вкладки');
  assert.ok(await page.evaluate('sent.every(c=>["/","/params","/charts","/pi"].includes(c))'));
  await page.click('Конфигуратор');
  await page.shows('Пароль ESP');
  assert.ok(await page.evaluate('!document.querySelector("header .menu-toggle")'));
  assert.ok(await page.evaluate('!document.querySelector(".local-config li")'));
  const signIn=async allow=>{
    await page.evaluate(`(()=>{
      window.allowLogin=${allow};
      for(const field of document.querySelectorAll('.local-config form input')){
        field.value='local-fixture';
        field.dispatchEvent(new Event('input'));
      }
    })()`);
    await page.click('Войти на ESP');
  };
  await signIn(false);
  await page.shows('Вход не выполнен');
  assert.ok(await page.evaluate('document.querySelector(".local-config input[type=password]").value===""&&sent.filter(cmd=>cmd==="/config").length===1'));
  await signIn(true);
  await page.shows('Элементы · 3 из 3');
  await checkLocalFilters(page);
  for(const width of [320,360,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('document.documentElement.scrollWidth<=innerWidth'));
    assert.ok(await page.evaluate('document.querySelector(".local-config li strong").getBoundingClientRect().bottom<=innerHeight'));
    assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".local-config li strong")].map(n=>n.innerText)'),['B','A','HIDDEN']);
  }
  await page.evaluate(`(()=>{const s=document.querySelector('.local-config input[type=search]');s.value='hidden';s.dispatchEvent(new Event('input'))})()`);
  await page.shows('Элементы · 1 из 3');
  await page.shows('Без виджета');
  await page.evaluate(`(()=>{const s=document.querySelector('.local-config input[type=search]');s.value='';s.dispatchEvent(new Event('input'))})()`);
  await checkOrderDraft(page);
  await undoLocal(page,'Черновик панели');
  assert.equal(await page.evaluate('document.querySelector(".local-config li strong").innerText'),'B');
  await checkOrderDraft(page);
  await page.click('Обновить конфигурацию');
  await page.shows('Элементы · 3 из 3');
  assert.ok(await page.evaluate('!/(omit-this|local-fixture)/.test(document.body.innerText+JSON.stringify(localStorage)+JSON.stringify(sessionStorage))'));
  await page.click('Панель');
  await page.until('document.querySelector(".dashboard-grid .widget span")?.innerText==="A"','shared LAN order');
  await page.click('Конфигуратор');
  await page.shows('Элементы · 3 из 3');
  await checkCaptionDraft(page);
  const lanKey='iotm.order.v1.'+JSON.stringify(['esp','/Temp/TEST']);
  await page.evaluate('localStorage.setItem('+JSON.stringify(lanKey)+',JSON.stringify(["a"]))');
  await page.click('Отменить изменение');
  await page.shows('Вид изменён в другом окне.');
  assert.ok(await page.evaluate('!document.querySelector(".undo")'));
  assert.deepEqual(await page.evaluate('JSON.parse(localStorage.getItem('+JSON.stringify(lanKey)+'))'),['a']);
  console.log('LAN undo passed: draft, order, tabs, rename, batch move, full reset, stale view guard and no requests');
  assert.ok(await page.evaluate('connections.length===1&&sent.filter(cmd=>cmd==="/auth").length===2'));
  await page.click('Подключение');
  await page.shows('IP контроллера');
  await page.click('Отключить ESP');
  await page.shows('Открыть панель');
  assert.ok(await page.evaluate('!document.querySelector("header .menu-toggle,header .connection-toggle")&&!document.querySelector("#connection-settings").hidden'));
  assert.ok(await page.evaluate('!document.querySelector(".local-config,.dashboard-grid")&&sent.every(c=>["/","/params","/charts","/pi","/config","/auth"].includes(c))'));
  await page.click('Открыть панель');
  await page.shows('ESP · Подключено');
  await page.click('Порядок элементов');
  await page.click('Сбросить');
  await page.shows('Отменить изменение');
  await page.click('Конфигуратор');
  await page.shows('Пароль ESP');
  await signIn(true);
  await page.shows('Элементы · 3 из 3');
  await page.click('Сценарий');
  await page.shows('Открыть scenario.txt');
  const espText='\uFEFF# 🌡️\r\nif onStart then hidden=a\r\nif b then a=1';
  const previous=await page.evaluate('sent.filter(c=>c!=="/pi")');
  const scenarioStorage=()=>page.evaluate('JSON.stringify([localStorage,sessionStorage])');
  const stored=await scenarioStorage();
  const currentText=()=>page.evaluate('document.querySelector(".local-scenario textarea").value');
  const requestScenario=async text=>{
    await page.evaluate('window.testScenario='+JSON.stringify(text));
    await page.evaluate('document.querySelector(".local-scenario .esp-read").click()');
  };
  await requestScenario(espText);
  await page.shows('Файл с ESP');
  await page.shows('На ESP · 3');
  assert.equal(await currentText(),espText.slice(1).replaceAll('\r\n','\n'));
  for(const width of [320,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:730,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".local-scenario[open],.local-scenario .body,.local-scenario .intro")].every(n=>n.scrollWidth<=n.clientWidth)'));
  }
  const downloadFrom=selector=>page.evaluate(`(async()=>{
    const click=HTMLAnchorElement.prototype.click;
    let download;
    HTMLAnchorElement.prototype.click=function(){download=fetch(this.href).then(async r=>({bytes:[...new Uint8Array(await r.arrayBuffer())],name:this.download}))};
    try{document.querySelector(${JSON.stringify(selector)}).click();return await download}
    finally{HTMLAnchorElement.prototype.click=click}
  })()`);
  assert.deepEqual(await downloadFrom('.local-scenario .backup'),{name:'scenario-esp.txt',bytes:[...new TextEncoder().encode(espText)]});
  await requestScenario(null);
  await page.shows('ESP не передал сценарий');
  assert.equal(await currentText(),espText.slice(1).replaceAll('\r\n','\n'));
  await requestScenario('bad\0text');
  await page.shows('ESP передал некорректный текст сценария.');
  assert.equal(await currentText(),espText.slice(1).replaceAll('\r\n','\n'));
  await page.evaluate('window.allowPreview=true');
  await requestScenario('if a then b=2');
  await page.until('document.querySelector(".local-scenario textarea")?.value==="if a then b=2"','fresh scenario');
  assert.deepEqual(await page.evaluate('sent.filter(c=>c!=="/pi")'),[...previous,...Array(4).fill('/config')]);
  assert.equal(await scenarioStorage(),stored);
  await page.evaluate('document.querySelector(".local-scenario .edit").click()');
  await page.evaluate('document.querySelector(".local-scenario textarea").select()');
  await page.command('Input.insertText',{text:'if a then b=3'});
  await page.shows('Есть изменения');
  assert.ok(await page.evaluate('!document.querySelector(".local-scenario .esp-read")'));
  const verify=async text=>{
    await page.until('document.querySelector(".local-scenario .verify")?.disabled===false','ready for ESP review');
    await page.evaluate('window.testScenario='+JSON.stringify(text));
    await page.evaluate('document.querySelector(".local-scenario .verify").click()');
  };
  const backToDraft=async()=>{
    await page.click('К редактированию');
    await page.until('!document.querySelector(".scenario-copy")','closed ESP review');
  };
  const compared=()=>page.evaluate('[...document.querySelectorAll(".scenario-copy code")].map(n=>n.textContent)');
  await verify('if a then b=2');
  await page.shows('Исходник на ESP не изменился.');
  assert.deepEqual(await compared(),['if a then b=2','if a then b=3']);
  await backToDraft();
  await verify('if a then b=3');
  await page.shows('Файл на ESP уже совпадает с черновиком.');
  await page.click('ESP → Черновик');
  await page.shows('Совпадение до байта.');
  await backToDraft();
  const remoteFile='\uFEFFif a then b=4';
  await verify(remoteFile);
  await page.shows('Конфликт версий.');
  assert.deepEqual(await compared(),['if a then b=2','if a then b=4']);
  for(const width of [320,768,1366]){
    await page.command('Emulation.setDeviceMetricsOverride',{width,height:730,deviceScaleFactor:1,mobile:width<600});
    assert.ok(await page.evaluate('[...document.querySelectorAll(".scenario-copy[open],.scenario-copy .content,.scenario-copy .actions,.scenario-copy .versions")].every(n=>n.scrollWidth<=n.clientWidth)'));
  }
  await page.click('ESP → Черновик');
  assert.deepEqual(await compared(),['if a then b=4','if a then b=3']);
  assert.deepEqual(await downloadFrom('.scenario-copy .download'),{name:'scenario-esp-current.txt',bytes:[...new TextEncoder().encode(remoteFile)]});
  await backToDraft();
  assert.equal(await currentText(),'if a then b=3');
  await page.click('Результат сверки');
  await page.until('document.querySelector(".scenario-copy[open] .versions")','reopened ESP comparison');
  await backToDraft();
  await verify(null);
  await page.shows('Сверка не выполнена.');
  assert.ok(await page.evaluate('!document.querySelector(".local-scenario .review,.scenario-copy")'));
  assert.equal(await currentText(),'if a then b=3');
  await page.evaluate('window.holdSettings=true');
  await verify('if a then b=5');
  await page.until('window.releaseSettings&&document.querySelector(".local-scenario .verify").disabled','waiting for final packet');
  const replaceDraft=async text=>{
    await page.evaluate('document.querySelector(".local-scenario textarea").select()');
    await page.command('Input.insertText',{text});
  };
  await replaceDraft('if a then b=6');
  await page.evaluate('window.releaseSettings()');
  await page.shows('Черновик изменился во время чтения.');
  assert.equal(await currentText(),'if a then b=6');
  assert.ok(await page.evaluate('!document.querySelector(".scenario-copy")'));
  await verify('if a then b=6');
  await page.shows('Файл на ESP уже совпадает с черновиком.');
  await backToDraft();
  await replaceDraft('if a then b=3');
  assert.ok(await page.evaluate('!document.querySelector(".local-scenario .review")'));
  assert.deepEqual(await page.evaluate('sent.filter(c=>c!=="/pi")'),[...previous,...Array(10).fill('/config')]);
  assert.equal(await scenarioStorage(),stored);
  console.log('LAN ESP review passed: unchanged, identical, conflict, missing, stale, cached comparison, no writes');
  const previewDraft=async (reply,delayed=false)=>{
    await page.until('document.querySelector(".check-esp")?.disabled===false','preview enabled');
    await page.evaluate('window.previewReply='+JSON.stringify(reply)+';window.delayPreview='+delayed+';document.querySelector(".check-esp").click()');
  };
  await page.shows('Текст черновика будет передан на ESP без шифрования');
  await replaceDraft('# test|draft\nif a b=3');
  await previewDraft('then|2');
  await page.shows('После условия ожидается then.');
  assert.equal(await page.evaluate('window.previewText'),'# test|draft\nif a b=3');
  await page.evaluate('document.querySelector(".jump-error").click()');
  assert.equal(await page.evaluate('document.querySelector(".local-scenario textarea").selectionStart'),13);
  await replaceDraft('if a then b=3');
  await previewDraft('valid|0',true);
  await page.until('!!window.releasePreview','preview delayed');
  await replaceDraft('if a then b=4');
  await page.evaluate('window.releasePreview()');
  await page.until('document.querySelector(".check-esp")?.disabled===false','preview stale');
  assert.ok(await page.evaluate('!document.body.innerText.includes("ESP принял синтаксис")'));
  await replaceDraft('if a then b=3');
  await previewDraft('valid|0');
  await page.shows('ESP принял синтаксис и привязки.');
  assert.equal(await scenarioStorage(),stored);
  assert.deepEqual(await page.evaluate('sent.filter(c=>c!=="/pi").slice(-3)'),Array(3).fill('/scncheck'));
  console.log('LAN authenticated preview passed: explicit draft, line navigation and stale results');
  await page.evaluate('window.simulateClose()');
  await page.shows('Связь с ESP потеряна.');
  assert.equal(await currentText(),'if a then b=3');
  await page.until('document.querySelector(".local-scenario .compare")?.disabled===false','offline draft');
  await page.evaluate('document.querySelector(".local-scenario .compare").click()');
  await page.shows('Сравнение с исходником');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".scenario-copy code")].map(n=>n.textContent)'),['if a then b=2','if a then b=3']);
  await page.click('К редактированию');
  await page.until('!document.querySelector(".scenario-copy")','closed comparison');
  await page.evaluate('document.querySelector(".local-scenario .heading button").click()');
  await page.until('!document.querySelector(".local-scenario")','released offline draft');
  console.log('LAN ESP scenario passed: authorized fresh reads, exact backup, missing and invalid replies, offline draft');
  await page.shows('Соединение с контроллером закрыто.');
  await page.shows('Открыть панель');
  assert.ok(await page.evaluate('!document.querySelector(".local-scenario,.undo,.dashboard-grid,header .connection-toggle,header .menu-toggle")'));
  await page.click('Открыть панель');
  await page.shows('ESP · Подключено');
  assert.ok(await page.evaluate('!document.querySelector(".undo")'));
  await page.click('Подключение');
  await page.click('Отключить ESP');
  await page.shows('Открыть панель');
  await page.click('Вернуться к MQTT');
  await page.shows('MQTT · Не подключено');
  console.log('LAN configurator passed: compact UI, login, filters, shared tab and order, reset and link loss');
  await page.command('Page.removeScriptToEvaluateOnNewDocument',{identifier:script.identifier});
  await page.command('Page.navigate',{url:url.replace('mqtt-classic','lab')+'#/'});
  const first='document.querySelector(".dashboard-grid .widget span")?.innerText';
  const ids='[...document.querySelectorAll(".config-table input[aria-label=Id]")].map(e=>e.value)';
  await page.until(first+'==="A"','original dashboard');
  await changeOrder(page,'b');
  await page.until(first+'==="B"','dashboard reordering');
  const previousStart=await page.evaluate('performance.timeOrigin');
  await page.command('Page.reload');
  await page.until('performance.timeOrigin!=='+previousStart+'&&window.sent?.includes("/params")&&'+first+'==="B"','saved dashboard');
  await page.evaluate('location.hash="/config"');
  await page.shows('Предпросмотр панели');
  assert.deepEqual(await page.evaluate(ids),['b','a','hidden']);
  await page.click('Порядок элементов');
  await page.evaluate('document.querySelector(\'dialog[open] button[aria-label="Выше a"]\').click()');
  await page.click('Отмена');
  assert.deepEqual(await page.evaluate(ids),['b','a','hidden']);
  await page.click('Предпросмотр панели');
  await page.until('document.querySelector("dialog[open] .binding code")?.innerText==="b"','ordered draft');
  await page.click('Закрыть');
  await changeOrder(page,'a');
  assert.deepEqual(await page.evaluate(ids),['a','b','hidden']);
  await page.shows('Нет изменений');
  await page.evaluate('location.hash="/"');
  await page.until(first+'==="A"','configurator order reflected in dashboard');
  await changeOrder(page,'b');
  await page.evaluate('location.hash="/config"');
  await page.shows('Предпросмотр панели');
  await page.evaluate(`(()=>{const input=document.querySelector('.item [data-title="Название"] input');
    input.value='Edited B';input.dispatchEvent(new Event('input'))})()`);
  await page.click('Порядок элементов');
  await page.click('Сбросить');
  assert.deepEqual(await page.evaluate(ids),['a','b','hidden']);
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.item [data-title="Название"] input')].map(e=>e.value)`),['A','Edited B','HIDDEN']);
  assert.ok(await page.evaluate('sent.every(c=>["/config","/txinfo","/","/charts","/params","/pi"].includes(c))'));
  await page.evaluate('document.querySelectorAll(".item button.expand-action")[1].click()');
  await page.evaluate(`(()=>{const order=document.getElementById('mod-b-order');order.value='-1';order.dispatchEvent(new Event('change'))})()`);
  assert.deepEqual(await page.evaluate(ids),['b','a','hidden']);
  await page.click('Предпросмотр панели');
  await page.until('document.querySelector("dialog[open] .binding code")?.innerText==="b"','draft respects order');
  await page.click('Закрыть');
  await page.click('Проверить изменения');
  await page.shows('Порядок');
  console.log('I9 browser passed: LAN display weights, all parameter frames, explicit connection, order modifier and preview');
  console.log('I8 browser passed: shared dashboard and configurator order, reload, preview, edit identity and reset');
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
    await checkDisplayOrder(browser,url);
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
