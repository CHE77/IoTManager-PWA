<script>
 import Panel from './Panel.svelte';
 import {defaultProfile,normalizeProfile,readProfiles,saveProfile,deleteProfile} from '../lib/connectionProfiles.js';
 export let mode='lab',profile=defaultProfile,password='',broker='offline',controller='offline',latency=null,device='',targets=[],busy=false,autoReconnect=true;
 export let onApply=()=>{},onDisconnect=()=>{},onAuto=()=>{};
 let draft={target:'default',...profile},secret=password,chosen=mode==='mqtt'?'mqtt':'lab',profiles=readProfiles(localStorage),message='',problem='';
 const statuses={offline:'Нет связи',connecting:'Подключение…',online:'Подключено',subscribing:'Подписка…',waiting:'Ожидание шлюза',error:'Ошибка'};
 function choose(name){const p=profiles.find(x=>x.name===name);if(p){draft={target:'default',...p};secret='';chosen='mqtt'}}
 function persist(){try{profiles=saveProfile(localStorage,draft);message='Профиль сохранён без пароля.';problem=''}catch(e){problem=e.message}}
 function remove(){try{profiles=deleteProfile(localStorage,draft.name);message='Профиль удалён.';problem=''}catch(e){problem=e.message}}
 function apply(){try{const p=chosen==='mqtt'?normalizeProfile(draft):profile;if(chosen==='mqtt'&&!secret)throw Error('Введите пароль брокера');problem='';onApply(chosen,p,chosen==='mqtt'?secret:'')}catch(e){problem=e.message}}
</script>
<Panel title="Подключение веб-приложения">
 <div class="browser-connection-grid">
  <form on:submit|preventDefault={apply}>
   <label class="setting-row">Режим<select bind:value={chosen} disabled={busy}><option value="lab">Локальный WebSocket (Web Lab)</option><option value="mqtt">Удалённый MQTT (WS/WSS)</option></select></label>
   {#if chosen==='mqtt'}
    <label class="setting-row">Сохранённый профиль<select value="" on:change={e=>choose(e.currentTarget.value)} disabled={busy}><option value="">Выберите профиль</option>{#each profiles as p}<option value={p.name}>{p.name}</option>{/each}</select></label>
    <label class="setting-row">Название профиля<input bind:value={draft.name} disabled={busy}/></label>
    <label class="setting-row">Адрес брокера<input bind:value={draft.url} disabled={busy}/></label>
    <label class="setting-row">Имя пользователя<input bind:value={draft.username} autocomplete="username" disabled={busy}/></label>
    <label class="setting-row">Маршрут устройства<input bind:value={draft.target} placeholder="default" disabled={busy}/></label>
    {#if targets.length}<label class="setting-row">Доступные маршруты<select value={draft.target} on:change={e=>draft={...draft,target:e.currentTarget.value}} disabled={busy}>{#each targets as t}<option value={t}>{t}</option>{/each}</select></label>{/if}
    <label class="setting-row">Пароль<input type="password" bind:value={secret} autocomplete="off" disabled={busy}/></label>
    <div class="actions"><button type="button" on:click={persist} disabled={busy}>Сохранить профиль</button><button type="button" on:click={remove} disabled={busy||!profiles.some(p=>p.name===draft.name)}>Удалить профиль</button></div>
   {/if}
   <button class="original-button" disabled={busy} type="submit">Подключиться / сменить режим</button>
  </form>
  <div>
   <div class="setting-row"><strong>Активный режим</strong><span>{mode==='mqtt'?'MQTT':'WebSocket'}</span></div>
   <div class="setting-row"><strong>Связь с брокером</strong><span class:link-ok={broker==='online'}>{mode==='mqtt'?(statuses[broker]||broker):'Не используется'}</span></div>
   <div class="setting-row"><strong>Связь с контроллером</strong><span class:link-ok={controller==='online'}>{statuses[controller]||controller}</span></div>
   <div class="setting-row"><strong>Задержка до контроллера</strong><span>{latency===null?'—':latency+' мс'}</span></div>
   <div class="setting-row"><strong>Устройство</strong><span>{device||'Не определено'}</span></div>
   {#if mode==='mqtt'}<label class="setting-row">Автовосстановление связи<input type="checkbox" checked={autoReconnect} on:change={e=>onAuto(e.currentTarget.checked)}/></label><button class="original-button" type="button" on:click={onDisconnect} disabled={busy}>Отключиться от MQTT</button>{/if}
   <p class="hint">Пароли не сохраняются в профилях. Маршруты задаются при запуске шлюза; наличие маршрута не гарантирует доступность контроллера. ID читается с выбранного устройства. Настройки браузера не записываются в ESP32.</p>
  </div>
 </div>
 {#if problem}<p class="error">{problem}</p>{/if}{#if message}<p class="notice">{message}</p>{/if}
</Panel>
<style>.browser-connection-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}.link-ok{color:#16a34a;font-weight:bold}.browser-connection-grid span{text-align:center;overflow-wrap:anywhere}@media(max-width:800px){.browser-connection-grid{grid-template-columns:1fr}}</style>
