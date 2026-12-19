<script>
 import {onDestroy} from 'svelte';
 import SettingsSafe from '../src/components/SettingsSafe.svelte';
 import NameDraft from './NameDraft.svelte';
 import {createSettingsSafeReader} from '../src/lib/mqttSettingsSafe.js';

 // Dev page only. Exercise the real G4 projection with synthetic authority
 // and in-memory frames. No MQTT client, network access or saved profiles.
 let device = 'ESP8266';
 let scenario = 'online';
 let generation = 0;
 let decision = null;
 let seconds = 0;
 let timer;
 $: scope = startSession(device, scenario, generation);
 $: root = '/Lab/' + device;
 $: state = ['offline', 'stale'].includes(scenario) ? scenario : 'observed';
 $: consent = decision?.scope === scope ? decision.status : 'pending';
 $: transport = ['online', 'slow', 'timeout', 'expire'].includes(scenario) ||
   (scenario === 'consent' && consent === 'approved') ? simulated(scope, root) : null;

 function startSession(device, scenario, generation) {
  clearInterval(timer);
  const expiresAt = performance.now() + (scenario === 'expire' ? 5000 : 60000);
  const current = Object.freeze({device, scenario, generation, expiresAt});
  if (scenario === 'consent') {
   seconds = 60;
   timer = setInterval(() => updateClock(current), 250);
  }
  return current;
 }

 function updateClock(current) {
  if (current !== scope) return;
  seconds = Math.max(0, Math.ceil((current.expiresAt - performance.now()) / 1000));
  if (!seconds) decide('expired');
 }

 function decide(status) {
  if (status === 'approved' && performance.now() >= scope.expiresAt) status = 'expired';
  if (status !== 'approved') clearInterval(timer);
  decision = {scope, status};
 }
 onDestroy(() => clearInterval(timer));

 function simulated(scope, root) {
  const session = Object.freeze({root, principal: 'fixture'});
  const reader = createSettingsSafeReader(() => session);
  let end;
  const ended = new Promise(resolve => { end = resolve; });
  const expiresAt = scope.expiresAt;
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
    <option value="consent">Разрешение владельца</option>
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
 {#if scenario === 'consent'}
  <section class="panel owner" aria-label="Локальное разрешение владельца">
   <h2>Разрешение владельца <span>{device}</span></h2>
   <p>Пользователь <bdi>fixture</bdi> запрашивает имя устройства и часовой пояс. Только чтение в текущей сессии.</p>
   {#if consent === 'pending' || consent === 'approved'}
    <p>{consent === 'approved' ? 'Доступ разрешён' : 'Ожидаем решения'} · осталось {seconds} с</p>
    {#if consent === 'pending'}
     <button type="button" class="approve" on:click={() => decide('approved')}>Разрешить чтение</button>
     <button type="button" on:click={() => decide('denied')}>Отклонить</button>
    {:else}
     <button type="button" class="revoke" on:click={() => decide('revoked')}>Отозвать доступ</button>
    {/if}
   {:else}
    <p role="status">{consent === 'expired' ? 'Время истекло.' : consent === 'denied' ? 'Запрос отклонён.' : 'Доступ отозван.'} Для нового запроса нажмите «Новая сессия».</p>
   {/if}
  </section>
 {/if}
 <SettingsSafe {scope} {root} {state} {transport} disabled={scenario === 'disabled'} let:snapshot>
  <NameDraft {snapshot}/>
 </SettingsSafe>
</main>

<style>
 header{color:#174858}
 header span{color:#7c4a0c;background:#fff3da;border-radius:20px;padding:5px 10px;font-size:12px}
 main{max-width:900px;margin:24px auto}
 h1{margin:0;color:#243b46;font-size:24px}
 p{line-height:1.5}
 .owner{margin-bottom:16px;padding:14px;color:#263b47}
 .owner h2{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:0;padding:0;border:0;font-size:15px}
 .owner span{font-size:12px;color:#174858;background:#edf5fa;border-radius:20px;padding:5px 10px}
 .owner p{margin:10px 0;color:#536673;font-size:14px}
 .owner button{padding:8px 12px;color:#334c5b;border-radius:6px}
 .owner .approve{background:#116964;border-color:#116964;color:white}
 .owner .revoke{color:#923d24;background:#fff6f1;border-color:#dfa98e}
 button:focus-visible{outline:3px solid #276ac2;outline-offset:3px}
 .controls{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin:22px 0}
 label{display:grid;gap:6px;font-weight:600;min-width:0}
 select,button{min-height:44px;max-width:100%;font-size:15px}
 select{background:white;min-width:0}
 @media(max-width:639px){
  main{margin:4px auto}
  .owner button{width:100%;margin-top:6px}
  .controls{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin:16px 0}
  select{font-size:16px}
 }
</style>
