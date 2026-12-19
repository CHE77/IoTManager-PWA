<script>
 import {onDestroy} from 'svelte';
 import {createSettingsPanel, settingsBlock, utcOffset} from '../lib/settingsPanel.js';

 export let scope;
 export let root;
 export let state;
 export let disabled = false;
 export let transport = null;

 const messages = {
  waiting: 'Ожидаем свежий ответ контроллера.',
  offline: 'Нет связи с контроллером. Настройки скрыты.',
  stale: 'Данные о связи устарели. Дождитесь нового ответа контроллера.',
  disabled: 'Прошивка отключила удалённый доступ. Настройки доступны в локальном веб-интерфейсе контроллера.',
  denied: 'Нет доступа к настройкам. Для чтения нужны разрешение владельца и защищённое подключение.',
  connecting: 'Подключаемся к защищённому каналу…',
  ready: 'Можно получить сохранённое имя и часовой пояс.',
  loading: 'Запрашиваем настройки…',
  failed: 'Не удалось получить подтверждённый ответ. Запрос можно повторить.',
  closed: 'Защищённое соединение закрыто. Настройки скрыты.',
  expired: 'Срок доступа истёк. Подключитесь заново.'
 };
 const time = new Intl.DateTimeFormat('ru-RU', {timeStyle: 'medium'});
 const bytes = new Intl.NumberFormat('ru-RU', {style: 'unit', unit: 'byte', unitDisplay: 'long'});
 let view = {status: 'waiting'};
 const panel = createSettingsPanel(next => view = next);
 $: panel.select(scope, root, settingsBlock(state, disabled), transport);
 $: readable = ['ready','loading','loaded','failed'].includes(view.status);
 onDestroy(panel.destroy);
</script>

<svelte:document on:visibilitychange={panel.recheck}/>
<section class="panel settings-safe" aria-label="Настройки контроллера">
 <div class="heading">
  <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
   <path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>
  </svg>
  <h2>Настройки контроллера</h2>
  {#if readable}<span class="mode">Только чтение</span>{/if}
 </div>
 {#if view.status === 'loaded'}
  <dl>
   <div><dt>Название устройства</dt><dd><bdi>{view.name}</bdi></dd></div>
   <div><dt>Часовой пояс</dt><dd>{utcOffset(view.timezone)}</dd></div>
   <div class="revision">
    <dt>Ревизия настроек</dt>
    <dd><details>
     <summary aria-label="Полная ревизия настроек">{view.revision.slice(0,12)}…</summary>
     <code>{view.revision}</code>
    </details></dd>
   </div>
  </dl>
 {/if}
 <div class="foot" class:loaded={view.status === 'loaded'}>
  <p role="status" class:warning={view.status === 'failed'}>
   {#if view.status === 'loaded'}
    Получено в {time.format(view.received)} · {bytes.format(view.length)}
   {:else}
    {messages[view.status]}
   {/if}
  </p>
  {#if readable}
   <button type="button" disabled={view.status === 'loading'} on:click={panel.read}>
    {view.status === 'loaded' ? 'Обновить' : view.status === 'failed' ? 'Повторить' : 'Прочитать настройки'}
   </button>
  {/if}
 </div>
</section>
{#if view.status === 'loaded' && $$slots.default}
 {#key view}
  <slot snapshot={view}/>
 {/key}
{/if}

<style>
 .settings-safe{padding:14px 16px;color:#263b47;overflow-wrap:anywhere}
 .heading,.foot{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
 .heading svg{color:#0d716d;flex:none}
 .heading h2{margin:0;padding:0;border:0;color:inherit;font-size:15px}
 .mode{font-size:12px;font-weight:600;color:#12635f;background:#e5f5f1;border-radius:20px;padding:5px 10px;margin-left:auto}
 dl{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr) minmax(0,1fr);gap:16px;margin:18px 0;max-width:980px}
 dt{font-size:13px;font-weight:400;color:#536673}
 dd{margin:5px 0 0;font-size:16px;font-weight:600}
 dd bdi{white-space:pre-wrap}
 summary{cursor:pointer;font:14px monospace;color:#0d6765;line-height:1.4}
 code{display:block;font-size:12px;line-height:1.5;margin-top:6px;user-select:all}
 .foot{justify-content:space-between;margin-top:8px}
 .foot.loaded{border-top:1px solid #e3ebed;padding-top:12px}
 p{margin:0;color:#536673;font-size:13px;line-height:1.5}
 .warning{color:#934411}
 button{background:#116964;border:1px solid #116964;color:white;padding:8px 16px;min-height:38px;border-radius:6px}
 button:disabled{opacity:.65;cursor:wait}
 button:focus-visible,summary:focus-visible{outline:3px solid #276ac2;outline-offset:3px}
 @media(max-width:639px){
  .settings-safe{padding:14px}
  .mode{margin:0}
  dl{grid-template-columns:1fr;gap:14px}
  button{min-height:44px;width:100%}
  summary{line-height:44px}
  .revision dd{margin:0}
 }
</style>
