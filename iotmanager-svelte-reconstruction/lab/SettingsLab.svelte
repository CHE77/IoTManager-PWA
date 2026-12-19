<script>
 import SettingsSafe from '../src/components/SettingsSafe.svelte';
 import {createSettingsSafeReader} from '../src/lib/mqttSettingsSafe.js';

 // Dev page only. Exercise the real G4 projection with synthetic authority
 // and in-memory frames. No MQTT client, network access or saved profiles.
 let device = 'ESP8266';
 let scenario = 'online';
 let generation = 0;
 $: scope = Object.freeze({device, scenario, generation});
 $: root = '/Lab/' + device;
 $: state = ['offline', 'stale'].includes(scenario) ? scenario : 'observed';
 $: transport = ['online', 'slow', 'timeout', 'expire'].includes(scenario)
   ? simulated(scope, root) : null;

 function simulated(scope, root) {
  const session = Object.freeze({root, principal: 'fixture'});
  const reader = createSettingsSafeReader(() => session);
  let end;
  const ended = new Promise(resolve => { end = resolve; });
  const expiresAt = performance.now() + (scope.scenario === 'expire' ? 5000 : 60000);
  const sample = scope.device === 'ESP8266'
    ? {name: 'Теплица', timezone: 2} : {name: 'Мастерская'};
  async function read(seq) {
   if (!reader.begin(seq)) return null;
   await new Promise(resolve => setTimeout(resolve, scope.scenario === 'slow' ? 2500 : 320));
   if (scope.scenario === 'timeout' && seq === 1) { reader.cancel(); return null; }
   const json = new TextEncoder().encode(JSON.stringify(sample));
   const bytes = new Uint8Array(38 + json.length);
   bytes.set([1, 0x81]);
   new DataView(bytes.buffer).setUint32(2, seq, false);
   bytes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', json)), 6);
   bytes.set(json, 38);
   return reader.accept({session, topic: reader.replyTopic, verified: true,
     retain: false, dup: false, qos: 0, bytes});
  }
  return {scope, root, read, expiresAt, ready: Promise.resolve(true), ended,
    close() { reader.close(); end(); }};
 }
</script>

<header><strong>IoT Manager</strong><span>Тестовый стенд</span></header>
<main>
 <h1>Чтение настроек</h1>
 <p>Данные смоделированы. Страница работает без брокера и не подключается к устройствам.</p>
 <div class="controls">
  <label>Контроллер
   <select bind:value={device}><option>ESP8266</option><option>ESP32</option></select>
  </label>
  <label>Сценарий
   <select bind:value={scenario}>
    <option value="online">На связи</option>
    <option value="disabled">Доступ отключён прошивкой</option>
    <option value="denied">Нет разрешения</option>
    <option value="offline">Нет связи</option>
    <option value="stale">Данные устарели</option>
    <option value="slow">Ответ с задержкой</option>
    <option value="timeout">Первый запрос без ответа</option>
    <option value="expire">Доступ на 5 секунд</option>
   </select>
  </label>
  <button type="button" on:click={() => generation++}>Новая сессия</button>
 </div>
 <SettingsSafe {scope} {root} {state} {transport} disabled={scenario === 'disabled'}/>
</main>

<style>
 header{color:#174858}
 header span{color:#7c4a0c;background:#fff3da;border-radius:20px;padding:5px 10px;font-size:12px}
 main{max-width:900px;margin:24px auto}
 h1{margin:0;color:#243b46;font-size:24px}
 p{line-height:1.5}
 .controls{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin:22px 0}
 label{display:grid;gap:6px;font-weight:600;min-width:0}
 select,button{min-height:44px;max-width:100%;font-size:15px}
 select{background:white;min-width:0}
 @media(max-width:639px){
  main{margin:4px auto}
  .controls{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin:16px 0}
  select{font-size:16px}
 }
</style>
