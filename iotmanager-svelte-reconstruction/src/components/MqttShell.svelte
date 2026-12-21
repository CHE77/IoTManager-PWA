<script>
 import {onMount} from 'svelte';
 import Classic from './Classic.svelte';
 import {readClassicProfiles} from '../lib/classicProfiles.js';

 let offline=!navigator.onLine, installPrompt, update=false, unavailable=false;
 let lastProfile=null, registration, paused=false;
 function showOffline(){
  offline=true;
  try{
   const {profiles,selected}=readClassicProfiles(localStorage);
   lastProfile=profiles.find(p=>p.name===selected);
  }catch{lastProfile=null;}
 }
 function offerInstall(event){event.preventDefault();installPrompt=event;}
 async function install(){
  const prompt=installPrompt;
  installPrompt=null;
  if(prompt)await prompt.prompt();
 }
 function checkUpdate(){
  if(!offline&&document.visibilityState==='visible')registration?.update().catch(()=>{});
 }
 onMount(()=>{
  if(offline)showOffline();
  if(!window.isSecureContext||!('serviceWorker' in navigator)){unavailable=true;return;}
  let disposed=false;
  function track(){
   const candidate=registration.installing;
   if(!candidate)return;
   candidate.addEventListener('statechange',()=>{
    if(candidate.state==='installed'&&registration.active)update=true;
    if(candidate.state==='redundant'&&!registration.active)unavailable=true;
   });
  }
  navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).then(reg=>{
   if(disposed)return;
   registration=reg;
   update=!!reg.waiting;
   reg.addEventListener('updatefound',track);
   track();
  }).catch(()=>{unavailable=true;});
  return ()=>{disposed=true;registration?.removeEventListener('updatefound',track);};
 });
</script>

<svelte:window on:offline={showOffline} on:online={()=>{offline=false;checkUpdate();}}
 on:beforeinstallprompt={offerInstall} on:appinstalled={()=>installPrompt=null}/>
<svelte:document on:visibilitychange={checkUpdate}/>
{#if update}
 <p class="banner" role="status">Доступно обновление. Завершите операции и закройте все окна IoT Manager. При следующем запуске откроется новая версия.</p>
{:else if unavailable}
 <p class="banner" role="status">Запуск без сети недоступен. Используйте HTTPS или локальный сервер на этом устройстве.</p>
{:else if installPrompt && !offline}
 <div class="banner"><button type="button" on:click={install}>Установить IoT Manager</button></div>
{/if}

{#if offline}
 <main class="offline">
  <div class="brand"><img src="/iot-192.png" alt="" width="44" height="44"/> IoT Manager</div>
  <h1>Нет сети</h1>
  <p role="status">Данные устарели. Доступен только просмотр.</p>
  {#if lastProfile?.devices.length}
   <h2>{lastProfile.name}</h2>
   <div class="dashboard-grid">
    {#each lastProfile.devices as device (device.id)}
     <article class="panel">
      <h3><bdi>{device.lastName?.value||device.name||device.id}</bdi></h3>
      {#if device.lastName||device.name}<small>ID · {device.id}</small>{/if}
      {#if device.lastName}
       <p>Имя из последней публикации /info</p>
       <time datetime={new Date(device.lastName.at).toISOString()}>{new Date(device.lastName.at).toLocaleString('ru-RU')}</time>
      {/if}
      {#if device.preview}
       <p>Последний сохранённый heartbeat</p>
       <time datetime={new Date(device.preview.at).toISOString()}>{new Date(device.preview.at).toLocaleString('ru-RU')}</time>
       <dl>
        <dt>Свободная RAM</dt><dd>{device.preview.heap==null?'—':device.preview.heap.toLocaleString('ru-RU')+' Б'}</dd>
        <dt>Время работы</dt><dd>{device.preview.uptime.toLocaleString('ru-RU')} с</dd>
       </dl>
      {:else}<p>Нет сохранённых измерений</p>{/if}
     </article>
    {/each}
   </div>
  {:else}
   <p>Нет сохранённых устройств. Для просмотра показателей без сети сохраните профиль MQTT и дождитесь heartbeat.</p>
  {/if}
  <p>При включённом автовходе подключение восстановится после возврата сети. Проверьте результат последней команды. Команды не повторяются автоматически.</p>
 </main>
{:else}
 <Classic bind:paused/>
{/if}

<style>
 .banner{background:#103b46;color:white;padding:10px 16px;margin:0;line-height:1.5}
 .banner button{background:#c6fae8;color:#103b46;border:0;border-radius:8px;font:inherit;font-weight:600;min-height:44px;padding:8px 16px}
 .offline{max-width:1100px;margin:0 auto;padding:clamp(20px,4vw,48px);color:#24404a;overflow-wrap:anywhere}
 .brand{display:flex;gap:12px;align-items:center;font-weight:650}
 .brand img{border-radius:12px}
 h1{font-size:clamp(28px,5vw,40px);margin:26px 0 4px}
 h2{font-size:20px;margin:28px 0 12px}
 h3{font-size:18px;margin:0}
 bdi{white-space:pre-wrap}
 p{margin:6px 0}
 article{margin:0;padding:18px;background:white}
 article p{font-size:14px;color:#52666d;margin-top:16px}
 time{font-variant-numeric:tabular-nums}
 dl{display:grid;grid-template-columns:1fr auto;gap:8px;margin-bottom:0;border-top:1px solid #dae2e4;padding-top:14px}
 dd{margin:0;text-align:right;font-weight:600}
</style>
