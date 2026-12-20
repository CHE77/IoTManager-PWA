<script>
 import {onMount} from 'svelte';
 import {root} from './settingsRoutes.js';
 import {createLabReader} from './settingsReader.js';
 import SettingsSafe from '../src/components/SettingsSafe.svelte';
 import ConfigManifest from './ConfigManifest.svelte';
 import Catalogs from './Catalogs.svelte';
 import Bindings from './Bindings.svelte';
 import NameDraft from './NameDraft.svelte';
 import OwnerName from './OwnerName.svelte';

 export let readerUrl;
 const owner = Boolean(readerUrl);
 const stages = {
  idle: 'Сессия не начата', starting: 'Подключаем контроллер…',
  pending: 'Ожидаем решения владельца', approving: 'Подключаем клиента…',
  active: 'Чтение разрешено', closing: 'Закрываем доступ…',
  denied: 'Запрос отклонён', revoked: 'Доступ отозван', expired: 'Время истекло',
  closed: 'Сессия закрыта', failed: 'Соединение прервано', offline: 'Нет связи со стендом'
 };
 let stage = 'offline';
 let epoch = 0;
 let seconds = 0;
 let deadline = 0;
 let scope;
 let transport = null;
 let busy = false;
 let error = false;
 let pendingId = '';
 let changed = false;
 let mode;
 $: indexOnly=mode==='configIndex';
 $: catalog=mode==='catalog';
 $: bindings=mode==='bindings';
 $: approval=bindings?['approve-bindings','Разрешить привязки']:
    catalog?['approve-catalog','Разрешить каталоги']:
    indexOnly?['approve-index','Разрешить сводку']:['approve','Разрешить чтение'];
 $: timed = ['pending','approving','active'].includes(stage);

 async function request(action, id) {
  return fetch('/'+action+'/'+id, {method:'POST', headers:{'X-Lab':'settings'},
    cache:'no-store', credentials:'omit'});
 }
 async function decide(action) {
  busy = true;
  try {
   error = !(await request(action,epoch)).ok;
  } catch { error = true; }
  finally { busy = false; }
 }

 function update(next) {
  transport?.close();
  transport = null;
  error = false;
  changed = Boolean(next.changed);
  epoch = next.epoch;
  stage = next.stage;
  deadline = performance.now() + next.remaining;
  seconds = Math.ceil(next.remaining/1000);
  mode = next.mode;
  scope = Object.freeze({epoch,mode});
  if (!owner && stage === 'active' && next.remaining > 0) transport = createLabReader(scope,deadline);
 }
 onMount(() => {
  const events = new EventSource('/events');
  events.onmessage = event => update(JSON.parse(event.data));
  events.onerror = () => update({epoch,stage:'offline',remaining:0});
  const timer = setInterval(() => {
   seconds = Math.max(0,Math.ceil((deadline-performance.now())/1000));
  },250);
  return () => { clearInterval(timer); events.close(); transport?.close(); };
 });
</script>

<svelte:head><title>{owner ? 'Владелец' : 'Чтение настроек'} · IoT Manager</title></svelte:head>
<header><strong>IoT Manager</strong><span>Локальный стенд MQTT</span></header>
<main>
 <h1>{owner ? 'Разрешение владельца' : bindings ? 'Элементы и виджеты' : catalog ? 'Каталоги контроллера' : indexOnly ? 'Сводка конфигурации' : 'Чтение настроек'}</h1>
 <p>Тестовый ESP8266 · пользователь <bdi>reader_1</bdi></p>
 <section class="panel session" aria-label="Состояние сессии">
  <div class="row">
   <strong role="status" class:active={stage === 'active'}>{stages[stage]}</strong>
   {#if timed}<span class="clock">{seconds} с</span>{/if}
  </div>
  {#if timed}
   <progress max="60" value={seconds} aria-label="Осталось секунд"></progress>
  {/if}
  {#if owner}
   {#if bindings}
    <p>Клиент увидит ID и типы настроенных элементов, их виджеты и названия вкладок. Показания, сценарий и параметры модулей останутся на контроллере.</p>
   {:else if catalog}
    <p>Клиент увидит типы и идентификаторы доступных модулей и виджетов. Настройки, сценарий и параметры экземпляров останутся на контроллере.</p>
   {:else if indexOnly}
    <p>Клиент увидит номер поколения и размеры пяти документов. Содержимое документов и настройки останутся на контроллере.</p>
   {:else if timed}
    <p>Клиент сможет прочитать только имя и часовой пояс.</p>
   {:else}
    <p>Выберите, какие данные сможет прочитать клиент. Каждое разрешение действует только в своей сессии.</p>
   {/if}
   <p>На решение и чтение даётся 60 секунд. Закрытие последней вкладки владельца завершает сессию.</p>
   <div class="actions">
    {#if stage === 'pending'}
     <button disabled={busy || !seconds} on:click={() => decide(approval[0])}>{approval[1]}</button>
     <button class="secondary" disabled={busy || !seconds} on:click={() => decide('deny')}>Отклонить</button>
    {:else if stage === 'active' || stage === 'approving'}
     <button class="stop" disabled={busy} on:click={() => decide('revoke')}>Отозвать доступ</button>
    {:else if !['offline','starting','closing'].includes(stage)}
     {#if epoch < 192}
      <button disabled={busy} on:click={() => decide('start')}>{epoch ? 'Новая сессия' : 'Начать сессию'}</button>
      <button class="secondary" disabled={busy} on:click={() => decide('start-index')}>Сводка конфигурации</button>
      <button class="secondary" disabled={busy} on:click={() => decide('start-catalog')}>Каталоги модулей и виджетов</button>
      <button class="secondary" disabled={busy} on:click={() => decide('start-bindings')}>Элементы и виджеты</button>
     {:else}
      <p>Достигнут лимит сессий. Перезапустите стенд.</p>
     {/if}
    {/if}
   </div>
   {#if error}<p role="alert">Действие не выполнено. Проверьте состояние сессии.</p>{/if}
  {:else if stage === 'active'}
   <p>Браузер проверяет и расшифровывает ответ через Web Crypto.</p>
  {:else}
   <p>Доступ открывает владелец в отдельной вкладке.</p>
  {/if}
 </section>
 {#if owner}
  <a href={readerUrl} target="_blank" rel="noopener noreferrer">Открыть страницу чтения ↗</a>
  {#if stage === 'active' && seconds && mode==='settingsSafe'}
   {#key epoch}<OwnerName {epoch} bind:pendingId/>{/key}
  {:else if pendingId}
   <p role="status">Результат сохранения неизвестен. Проверьте его в следующей сессии в этой вкладке.</p>
  {/if}
 {:else if bindings}
  {#if transport && seconds}
   {#key transport}<Bindings {transport}/>{/key}
  {/if}
 {:else if catalog}
  {#if transport && seconds}
   {#key transport}<Catalogs {transport}/>{/key}
  {/if}
 {:else if indexOnly}
  {#if transport && seconds}
   {#key transport}<ConfigManifest {transport}/>{/key}
  {/if}
 {:else}
  {#if changed}<p role="status">Владелец изменил название. Предыдущие данные сброшены.</p>{/if}
  <SettingsSafe {scope} {root} {transport} state={stage === 'offline' ? 'offline' : 'observed'} let:snapshot>
   <NameDraft {snapshot}/>
  </SettingsSafe>
 {/if}
 <footer>Данные тестовые. Чтение идёт через локальный брокер. Владелец меняет имя только на компьютере. Физические устройства не подключены.</footer>
</main>

<style>
 header{color:#174858}
 header span{color:#7c4a0c;background:#fff3da;border-radius:20px;padding:5px 10px;font-size:12px}
 main{width:min(640px,calc(100% - 28px));margin:32px auto;color:#263b47}
 h1{font-size:24px;margin:0}
 p,footer{line-height:1.5;color:#536673}
 .session{padding:18px;margin:20px 0 14px}
 .row,.actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
 .row{font-size:16px;justify-content:space-between}
 .active,a{color:#0d6765}
 .clock{font-variant-numeric:tabular-nums;color:#536673;font-size:14px}
 progress{width:100%;height:8px;accent-color:#116964;margin-top:12px}
 button,a{font-size:15px;font-weight:600;min-height:44px}
 button{padding:10px 16px;color:white;background:#116964;border:1px solid #116964;border-radius:6px}
 .secondary{background:white;color:#334c5b;border-color:#b6c4cc}
 .stop{background:#fff6f1;color:#923d24;border-color:#dfa98e}
 button:disabled{opacity:.6}
 button:focus-visible,a:focus-visible{outline:3px solid #276ac2;outline-offset:3px}
 a{display:inline-flex;align-items:center;text-underline-offset:4px}
 footer{margin-top:24px;font-size:13px}
 @media(max-width:480px){main{margin:18px auto}.session{padding:14px}button{width:100%}header{gap:8px}}
</style>
