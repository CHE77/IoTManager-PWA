<script>
 import {onMount,onDestroy,tick} from 'svelte';
 import {version} from '../../package.json';
 import {rememberClassicHeartbeat,normalizeClassicProfile,sameClassicScope,readClassicProfiles,saveClassicProfile,selectClassicProfile,deleteClassicProfile,rememberClassicDevices,nameClassicDevice,forgetClassicDevice,seedClassicFleet} from '../lib/classicProfiles.js';
 import {classicChartView,pruneClassicCharts} from '../lib/classicCharts.js';
 import {trace} from '../lib/trace.js';
 import LocalDashboard from './LocalDashboard.svelte';
 let localView=false,mqttMenu=null,lanMenu=null,lanReady=false,lanOpen=false;
 $: menu=localView?lanMenu:mqttMenu;
 $: connected=localView?lanReady:ready;
 function switchView(){
  lanOpen=false;
  lanReady=false;
  localView=!localView;
  window.scrollTo(0,0);
 }
 let connectionOpen=false,detailsOpen=false,overview;
 async function toggleConnection(){
  if(localView)lanOpen=!lanOpen;
  else connectionOpen=!connectionOpen;
  await tick();
  window.scrollTo(0,0);
 }
 async function showDashboard(){
  connectionOpen=false;
  detailsOpen=false;
  await tick();
  if(ready&&!localView){
   overview?.focus({preventScroll:true});
   window.scrollTo(0,0);
  }
 }
 import {orderKey} from '../lib/displayOrder.js';
 import Panel from './Panel.svelte';import Dashboard from './Dashboard.svelte';
 import SettingsSafe from './SettingsSafe.svelte';
 import {classicOptions,classicPacket,emptyClassic,classicControllableIds,classicControlCommand,classicControlMode,classicControlObserved,classicDiscoveryOptions,classicDiscoveryPacket,emptyClassicFleet,reduceClassicFleet,classicLivePacket,finishClassicProbe,classicBrokerLost,classicAvailability,tickClassicHeartbeat,classicNeedsProbe,beginClassicProbe,classicNameView,CLASSIC_PROBE_INTERVAL,CLASSIC_PROBE_WINDOW} from '../lib/mqttClassic.js';
 let url='ws://127.0.0.1:9002/mqtt',prefix='/IoTmanager',id='10995488-1458208',user='classic-ui',password='';
 let discovery=false,fleet=emptyClassicFleet(),selected='';
 let client=null,epoch=0,broker='idle',ready=false,loading=false,error='',notice='',data=emptyClassic(),timer=null,opts=null,lastMessage='';
 const statuses={idle:'Не подключено',connecting:'Подключение…',disconnected:'Отключено',failed:'Ошибка подключения',online:'Подключено'};
 $: status=broker==='online'&&!ready?'Подписка…':statuses[broker];
 function deviceStatus(device,state){
  return state==='online'?classicAvailability(device,true):'Нет подключения MQTT';
 }
 let pending=null,controlTimer=null,controlNotice='',requiresRefresh=false;
 let autoProbe=null,probe=null,nextProbeAt=0,extendedNotice='';
 let profiles=[],profileName='Домашний MQTT',savedName='',profileNotice='',activeScope=null;
 $: savedProfile=profiles.find(p=>p.name===savedName);
 $: profileMatches=matchesProfile(savedProfile,url,prefix,id,user,discovery);
 $: savedDevices=new Map((profileMatches?savedProfile.devices:[]).map(d=>[d.id,d]));
 function scope(){return normalizeClassicProfile({name:profileName,url,prefix,id,username:user,discovery});}
 function matchesProfile(p,url,prefix,id,user,discovery){try{return sameClassicScope(p,normalizeClassicProfile({name:'scope',url,prefix,id,username:user,discovery}))}catch{return false}}
 function applyStore(d){profiles=d.profiles;savedName=d.selected;}
 function loadProfile(p){profileName=p.name;url=p.url;prefix=p.prefix;id=p.id||'10995488-1458208';user=p.username;discovery=p.discovery;password='';fleet=seedClassicFleet(p);selected=discovery?([...fleet.keys()][0]||''):p.id;opts=null;activeScope=null;notice='';error='';controlNotice='';broker='idle';profileNotice='Профиль загружен.';}
 function chooseProfile(name){if(client||loading||!name)return;try{const d=selectClassicProfile(localStorage,name);applyStore(d);loadProfile(d.profiles.find(p=>p.name===name));}catch(e){profileNotice=e.message;}}
 function saveConnection(){
  try{
   const p=scope();
   // Keep the latest scoped aliases and snapshots even if another tab edited them.
   const d=saveClassicProfile(localStorage,{...p,devices:undefined});
   applyStore(d);
   profileNotice='Профиль сохранён без пароля.';
   if(sameClassicScope(activeScope,p)){
    const ids=[...fleet].filter(([,e])=>e.lastSeen!==null||e.infoSource==='live').map(([id])=>id);
    rememberDevices(ids);
   }else if(!client&&!loading){
    opts=null;activeScope=null;
    fleet=seedClassicFleet(d.profiles[0]);
    selected=discovery?([...fleet.keys()][0]||''):p.id;
   }
  }catch(e){profileNotice='Не удалось сохранить: '+e.message;}
 }
 function rememberDevices(ids){
  if(!savedName||!activeScope)return;
  try{
   const state=rememberClassicDevices(localStorage,savedName,activeScope,ids,import.meta.env.IOTM_PWA?fleet:undefined);
   // Background publications must not switch this tab to another tab's profile.
   profiles=state.profiles;
  }catch{profileNotice='Не удалось сохранить список устройств в браузере.';}
 }
 function renameDevice(device,name){try{applyStore(nameClassicDevice(localStorage,savedName,scope(),device,name));profileNotice='Локальный псевдоним сохранён в браузере.';}catch(e){profileNotice=e.message;}}
 function forgetDevice(device){if(client||loading)return;try{applyStore(forgetClassicDevice(localStorage,savedName,device));fleet=new Map(fleet);fleet.delete(device);if(selected===device)selected=[...fleet.keys()][0]||'';}catch(e){profileNotice=e.message;}}
 function removeProfile(){if(client||loading||!savedName)return;try{applyStore(deleteClassicProfile(localStorage,savedName));fleet=emptyClassicFleet();selected='';opts=null;activeScope=null;profileNotice='Профиль удалён.';}catch(e){profileNotice=e.message;}}
 onMount(()=>{try{const d=readClassicProfiles(localStorage);applyStore(d);const p=d.profiles.find(x=>x.name===d.selected);if(p)loadProfile(p);}catch{profileNotice='Хранилище браузера недоступно.';}});
 $: visibleFleet=(activeScope?matchesProfile(activeScope,url,prefix,id,user,discovery):profileMatches)?fleet:emptyClassicFleet();
 $: devices=[...visibleFleet.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([device,item])=>{
  const saved=savedDevices.get(device);
  return {device,item,saved,row:classicNameView(item,saved,device,broker==='online')};
 });
 $: currentDevice=discovery?(visibleFleet.has(selected)?selected:''):id;
 $: entry=visibleFleet.get(currentDevice);
 $: label=classicNameView(entry,savedDevices.get(currentDevice),currentDevice,broker==='online');
 $: data=entry?.data||emptyClassic();
 $: chartView=classicChartView(data);
 $: lastMessage=entry?.lastSeen!=null?new Date(entry.lastSeen).toLocaleTimeString('ru-RU'):'';
 $: availability=deviceStatus(entry,broker);
 $: activeOpts=discovery?(selected&&opts?{...opts,id:selected,root:opts.prefix+'/'+selected}:null):opts;
 $: controlIds=ready&&broker==='online'&&!loading&&!pending&&!requiresRefresh&&!entry?.needsSync?classicControllableIds(activeOpts,data):[];
 function finishControl(kind,message){clearTimeout(controlTimer);controlTimer=null;pending=null;controlNotice=message;trace('control_result',{kind});if(!['confirmed','sent_action'].includes(kind)){requiresRefresh=true;}}
 function disconnect(){if(pending)finishControl('unknown','Связь прервана. Результат неизвестен; повторной отправки нет.');requiresRefresh=false;epoch++;clearTimeout(timer);clearInterval(autoProbe);timer=null;autoProbe=null;probe=null;const old=client;client=null;old?.end(true);broker='disconnected';notice='';extendedNotice='';error='';ready=false;loading=false;fleet=classicBrokerLost(fleet);password='';}
 function fail(message){
  disconnect();
  broker='failed';
  error=message;
  if(!localView)window.scrollTo(0,0);
 }
 async function connect(){if(client||loading)return;error='';notice='';controlNotice='';extendedNotice='';profileNotice='';broker='connecting';loading=true;const e=++epoch;try{
  opts=discovery?classicDiscoveryOptions(url,prefix):classicOptions(url,prefix,id);activeScope=normalizeClassicProfile({name:'session',url,prefix,id,username:user,discovery});const stored=profiles.find(p=>p.name===savedName);fleet=sameClassicScope(stored,activeScope)?seedClassicFleet(stored):emptyClassicFleet();selected=discovery?(fleet.has(selected)?selected:[...fleet.keys()][0]||''):opts.id;if(!discovery&&!fleet.has(opts.id))fleet.set(opts.id,{data:emptyClassic(),lastSeen:null});const mqtt=await import('mqtt');if(e!==epoch)return;
  const c=client=mqtt.connect(opts.endpoint,{username:activeScope.username||undefined,password:password||undefined,clientId:'iotm-classic-'+crypto.randomUUID(),protocolVersion:4,clean:true,reconnectPeriod:0,connectTimeout:7000,queueQoSZero:false});password='';
  c.on('error',err=>{
   if(e!==epoch)return;
   if(err.code===4||err.code===5)return fail('Брокер отклонил вход. Проверьте пользователя, пароль и права доступа.');
   fail(broker==='online'?'Связь с брокером прервана. Подключитесь заново.':'Не удалось подключиться. Проверьте адрес WebSocket и доступность брокера.');
  });
  c.on('close',()=>{if(e===epoch)fail(broker==='online'?'Связь с брокером прервана. Подключитесь заново.':'Соединение закрыто до подтверждения MQTT. Проверьте адрес WebSocket и параметры входа.')});
  c.on('message',(topic,bytes,packet)=>{if(e!==epoch||broker!=='online')return;
   const event=discovery?classicDiscoveryPacket(opts,topic,bytes,packet.retain):(()=>{const p=classicPacket(opts,topic,bytes,packet.retain);return p?{device:opts.id,packet:p}:null})();
   if(!event)return;const p=event.packet;
   // Only the first new layout frame in a HELLO round replaces the previous layout.
   // Other controllers and offline entries remain visible. Completeness is still unknown.
   if(probe&&classicLivePacket(p)){
    if(!probe.responded.has(event.device)){
     probe.responded.add(event.device);
     const old=fleet.get(event.device);if(old){fleet=new Map(fleet);fleet.set(event.device,{...old,data:{...old.data,values:Object.create(null)}});}
    }
    if(p.kind==='widget'&&!probe.layoutStarted.has(event.device)){
     probe.layoutStarted.add(event.device);
     const old=fleet.get(event.device);if(old){fleet=new Map(fleet);fleet.set(event.device,{...old,data:{...old.data,layout:[]}});}
    }
   }
   if(probe&&p.kind==='chart'){
    const old=fleet.get(event.device);const key=p.value.topic;
    // First historical packet of a HELLO round starts a new snapshot for this graph.
    if(old?.data.layout.some(w=>w.widget==='chart'&&w.topic===key)&&!probe.chartStarted.has(key)){
     probe.chartStarted.add(key);const charts={...old.data.charts};delete charts[key];fleet=new Map(fleet);fleet.set(event.device,{...old,data:{...old.data,charts}});
    }
   }
   const before=fleet.get(event.device);
   fleet=tickClassicHeartbeat(reduceClassicFleet(fleet,event));
   const after=fleet.get(event.device);
   if(p.kind==='heartbeat'&&after!==before&&after?.needsSync&&!probe)nextProbeAt=Math.min(nextProbeAt,Date.now()+1000);
   if(pending&&pending.device===event.device&&p.kind==='heartbeat'&&before?.heartbeat&&before.heartbeat.session!==after?.heartbeat?.session)finishControl('unknown','MQTT-сессия контроллера изменилась. Результат неизвестен.');
   const liveName=p.kind==='info'&&!p.retained&&after?.info===p.value;
   if((classicLivePacket(p)||p.kind==='info'||p.kind==='heartbeat')&&after&&sameClassicScope(savedProfile,activeScope)&&
      (liveName||!savedProfile.devices.some(d=>d.id===event.device)))rememberDevices([event.device]);
   if(p.kind==='heartbeat'&&after?.heartbeat===p.value&&savedName&&import.meta.env.IOTM_PWA&&import.meta.env.PROD){
    try{rememberClassicHeartbeat(localStorage,savedName,activeScope,event.device,p.value,after.heartbeatAt);}
    catch{profileNotice='Не удалось сохранить время и показатели heartbeat для просмотра без сети.';}
   }
   if(discovery&&!fleet.has(selected)&&fleet.has(event.device))selected=event.device;
   if(pending&&pending.device===event.device){
    if(p.kind==='state'&&p.value==='offline')finishControl('unknown','Контроллер сообщил offline. Результат неизвестен.');
    else if(classicControlObserved(p,pending.value,pending.id,pending.mode)){trace('control_observation',{kind:'mqtt_status'});finishControl('confirmed','Состояние '+pending.id+' подтверждено через MQTT: '+pending.value);}
   }
  });
  c.on('connect',()=>{if(e!==epoch)return;broker='online';c.subscribe(opts.topics,{qos:0},(err,grants)=>{if(e!==epoch)return;if(err||!grants||grants.length!==opts.topics.length||grants.some(g=>g.qos>=128))return fail('Брокер отклонил подписки. Проверьте ACL.');const start=()=>{if(e!==epoch)return;ready=true;loading=false;showDashboard();refresh();autoProbe=setInterval(()=>{
   fleet=tickClassicHeartbeat(fleet);
   if(pending&&['suspect','stale','offline'].includes(fleet.get(pending.device)?.data.state))finishControl('unknown','Связь с контроллером потеряна. Результат неизвестен.');
   if(Date.now()>=nextProbeAt&&classicNeedsProbe(fleet))refresh(true);
  },1000);};
  // Optional Extended subscription: a legacy ACL must not prevent Classic use.
  c.subscribe(opts.extendedTopics,{qos:0},(err2,g)=>{if(e!==epoch)return;if(err2||!g||g.length!==opts.extendedTopics.length||g.some(x=>x.qos>=128))extendedNotice='Extended: подписки недоступны. Используется Classic.';start();});});});
 }catch(e2){if(e===epoch)fail(e2.message||'Ошибка подключения');}}
 function refresh(automatic=false){
  if(!ready||!client?.connected||loading||pending)return;
  if(!automatic){requiresRefresh=false;controlNotice='';}
  clearTimeout(timer);error='';loading=true;
  fleet=beginClassicProbe(fleet);
  const round={startedAt:Date.now(),responded:new Set(),layoutStarted:new Set(),chartStarted:new Set()};probe=round;nextProbeAt=round.startedAt+CLASSIC_PROBE_INTERVAL;
  const e=epoch;notice=automatic?'Проверка связи (HELLO)…':'Запрос HELLO отправляется…';
  function failed(){if(e!==epoch||probe!==round)return;clearTimeout(timer);probe=null;loading=false;error='Не удалось отправить HELLO. Доступность не проверена.';fleet=classicBrokerLost(fleet);}
  timer=setTimeout(()=>{if(e!==epoch||probe!==round)return;fleet=pruneClassicCharts(finishClassicProbe(fleet,round.startedAt,round.responded),round.layoutStarted);probe=null;loading=false;notice=round.responded.size?'Получены свежие данные от '+round.responded.size+' контролл. Полнота набора не гарантирована.':'Нет свежих ответов на HELLO. Проверьте ESP и ACL.';},CLASSIC_PROBE_WINDOW);
  try{client.publish(opts.prefix,'HELLO',{qos:0,retain:false},err=>{if(e!==epoch||probe!==round)return;if(err)failed();});}catch{failed();}
 }
 function resume(){
  if(document.visibilityState!=='visible'||!ready||!client?.connected)return;
  fleet=tickClassicHeartbeat(fleet);
  if(Date.now()>=nextProbeAt)refresh(true);
 }
 function control(id,value){
  if(!ready||!client?.connected||loading||pending||requiresRefresh)return;
  const activeEntry=fleet.get(activeOpts?.id);if(activeEntry?.needsSync)return;
  const liveData=activeEntry?.data;
  let cmd;try{cmd=classicControlCommand(activeOpts,liveData,id,value)}catch(e){controlNotice=e.message;return}
  const e=epoch,c=client,request={value,id,device:activeOpts.id,mode:classicControlMode(activeOpts,liveData,id)};pending=request;controlNotice='Команда отправляется; ожидается свежее состояние…';
  controlTimer=setTimeout(()=>{if(e===epoch&&pending===request)finishControl('timeout','Нет подтверждения MQTT. Результат неизвестен. Обновите данные (HELLO) перед новой командой.');},6000);
  trace('mqtt_send',{kind:'classic_control',bytes:cmd.payload.length});
  try{c.publish(cmd.topic,cmd.payload,cmd.options,err=>{if(e!==epoch||pending!==request)return;if(err)finishControl('unknown','Ошибка отправки MQTT. Результат неизвестен. Повторной отправки нет.');else if(request.mode==='action')finishControl('sent_action','Команда кнопки передана MQTT-клиенту (QoS 0). Выполнение контроллером не подтверждено.');});}catch{if(pending===request)finishControl('unknown','Ошибка отправки MQTT. Повторной отправки нет.');}
 }
 function selectDevice(next){if(pending||next===selected)return;controlNotice='';selected=next;}
 onDestroy(disconnect);
</script>
<svelte:document on:visibilitychange={resume}/>
<header>
 {#if menu}<button type="button" class="menu-toggle" aria-label="Меню вкладок" aria-haspopup="dialog" on:click={()=>menu.open()}><span aria-hidden="true"></span></button>{/if}
 <strong>IoT Manager<span class:compact={connected}>{' · '}{localView?'Локальная сеть':'MQTT Classic'}</span></strong>
 {#if connected}
  <button class="connection-toggle" type="button" aria-expanded={localView?lanOpen:connectionOpen} aria-controls="connection-settings" on:click={toggleConnection}>Подключение</button>
 {/if}
 <span class="lab-label">{version}</span>
 {#if localView}
  <span class="connection" role="status" class:online={lanReady}>ESP · {lanReady?'Подключено':'Локальная сеть'}</span>
 {:else}
  <span class="connection" role="status" class:online={ready} class:failed={broker==='failed'}>MQTT · {status}</span>
 {/if}
</header>
<main>
{#if !connected}
 <p><button class="local-view" disabled={!!pending} on:click={switchView}>{localView?'Вернуться к MQTT':'Локальная сеть'}</button>
 {#if !localView&&import.meta.env.DEV}<a href="/?mode=esp-proxy#/login">Локальный ESP · конфигуратор</a>{/if}</p>
{/if}
{#if localView}
 <LocalDashboard bind:menu={lanMenu} bind:connected={lanReady} bind:connectionOpen={lanOpen} onBack={switchView}/>
{:else}
{#if error}<p class="error" role="alert">{error}</p>{/if}
<div id="connection-settings" hidden={ready&&!connectionOpen}>
<Panel title="Прямое подключение MQTT">
{#if !client&&!loading}<p>Проверьте профиль, введите пароль, если он нужен, и нажмите «Подключить».</p>{/if}
<div class="setting-row"><label>Сохранённый профиль <select value={savedName} disabled={!!client||loading} on:change={e=>chooseProfile(e.currentTarget.value)}><option value="">— выберите —</option>{#each profiles as p (p.name)}<option value={p.name}>{p.name}</option>{/each}</select></label></div>
<label class="setting-row">Имя профиля<input bind:value={profileName} maxlength="80"/></label>
<button type="button" on:click={saveConnection}>Сохранить профиль</button> <button type="button" disabled={!!client||loading||!savedName} on:click={removeProfile}>Удалить профиль</button>
<form on:submit|preventDefault={connect}>
<label class="setting-row">Адрес MQTT WebSocket<input bind:value={url} disabled={!!client||loading} required/></label>
<label class="setting-row">MQTT-префикс<input bind:value={prefix} disabled={!!client||loading} required/></label>
<label><input type="checkbox" bind:checked={discovery} disabled={!!client||loading}/> Обнаруживать все доступные контроллеры</label>
{#if !discovery}<label class="setting-row">ID контроллера<input bind:value={id} disabled={!!client||loading} required/></label>{/if}
<label class="setting-row">Пользователь<input bind:value={user} disabled={!!client||loading}/></label>
<label class="setting-row">Пароль<input type="password" bind:value={password} disabled={!!client||loading} autocomplete="current-password"/></label>
<button disabled={!!client||loading}>Подключить</button> <button type="button" disabled={!client&&!loading} on:click={disconnect}>Отключить</button>
</form><p class="hint">Для удалённого брокера необходим WSS. В профиле этого браузера хранятся адрес, пользователь, список устройств и последнее имя из свежей публикации /info с временем получения. Пароль не сохраняется; при новом подключении его нужно ввести снова. Для локального теста используйте отдельную учётную запись с ограниченным ACL.</p>
<p class="hint">HELLO рассылается всем устройствам с этим префиксом. Права на управление виджетами определяет ACL брокера.</p>
</Panel>
</div>
{#if profileNotice}<p class="notice" role="status">{profileNotice}</p>{/if}
{#if ready}
 <section class="overview" aria-label="Панель контроллера" tabindex="-1" bind:this={overview}>
  <div class="identity">
   {#if discovery&&devices.length>1}
    <select aria-label="Выбор контроллера" disabled={!!pending} value={currentDevice} on:change={e=>selectDevice(e.currentTarget.value)}>
     {#each devices as {device,row} (device)}
      <option value={device}>{row.name}{row.name!==device?' · '+device:''}</option>
     {/each}
    </select>
   {:else}
    <strong><bdi>{currentDevice?label.name:'Поиск контроллеров'}</bdi></strong>
   {/if}
   {#if currentDevice}
    <div class="device-state" class:live={entry?.data.state==='observed'}>
     {availability}{lastMessage?' · '+lastMessage:''}
    </div>
    {#if label.cached}<div class="hint">Имя из профиля{label.brokerName?' · у брокера другое имя':''}</div>{/if}
   {/if}
  </div>
  <div class="quick">
   <button type="button" aria-expanded={detailsOpen} aria-controls="device-details" on:click={()=>detailsOpen=!detailsOpen}>Сведения</button>
   <button type="button" aria-label="Обновить (HELLO)" disabled={loading||!!pending} on:click={()=>refresh()}><span class="compact">Обновить (</span>HELLO<span class="compact">)</span></button>
   <button type="button" disabled={!!pending} on:click={switchView}>Локальная сеть</button>
  </div>
 </section>
 {#if loading}<p class="sync" role="status">Обновление по HELLO… Команды временно недоступны.</p>
 {:else if !data.layout.length&&!error}
  <p class="notice" role="status">{currentDevice?'Виджеты пока не получены.':'Контроллеры не ответили.'} Проверьте выбор устройства, MQTT-префикс и ACL.</p>
 {/if}
{/if}
{#if extendedNotice}<p class="notice">{extendedNotice}</p>{/if}
{#if requiresRefresh}<p class="error">Обновите данные (HELLO) перед новой командой.</p>{/if}
{#if controlNotice}<p class="notice" role="status">{controlNotice}</p>{/if}
<div id="device-details" hidden={ready&&!detailsOpen}>
{#if notice}<p class="notice">{notice}</p>{/if}
{#if discovery}
<Panel title="Обнаруженные контроллеры">
<p>В списке: {visibleFleet.size} (сохранённые и обнаруженные). Сохранённые устройства не считаются доступными до свежего ответа. Видимость новых устройств определяется ACL.</p>
{#each devices as {device,item:entry,saved,row} (device)}
<button type="button" disabled={!!pending||device===selected} on:click={()=>selectDevice(device)}><bdi>{row.name}</bdi>{device===selected?' · выбран':''}</button>
<span> · {row.cached?'из профиля · '+device+' · ':entry.info?.name||saved?.name?device+' · ':''}{entry.data.layout.length} видж. · {Object.keys(entry.data.values).length} знач. · {deviceStatus(entry,broker)}{entry.lastSeen?' · '+new Date(entry.lastSeen).toLocaleTimeString():''}</span>
{#if !entry.info?.name&&saved}<label> Локальное имя (старые прошивки) <input aria-label={'Локальное имя '+device} value={saved.name||''} maxlength="80" on:change={e=>renameDevice(device,e.currentTarget.value)}/></label>{/if}{#if saved} <button type="button" disabled={!!client||loading} on:click={()=>forgetDevice(device)}>Забыть</button>{/if}<br/>
{/each}
{#if ready&&!loading&&!visibleFleet.size}<p>Нет сообщений контроллеров. Проверьте ACL и MQTT-префикс, затем обновите HELLO.</p>{/if}
</Panel>
{/if}
{#if entry}
<Panel title="Сведения о контроллере">
<p>Виджетов: {data.layout.length} · Значений: {Object.keys(data.values).length} · Последнее сообщение: {lastMessage||'—'}</p>
<dl class="device-info">
 <dt>Название устройства</dt><dd><bdi>{label.name}</bdi></dd>
 <dt>Источник названия</dt><dd>{label.source}</dd>
 <dt>{label.cached?'Получено ранее':'Получено /info'}</dt><dd>{label.at!=null?new Date(label.at).toLocaleString():'—'}</dd>
 {#if label.brokerName}
  <dt>Другое имя у брокера</dt>
  <dd><bdi>{label.brokerName}</bdi> · retained. Чтобы уточнить имя, нажмите «Обновить (HELLO)» после подключения.</dd>
 {/if}
 <dt>ID</dt><dd>{currentDevice}</dd>
 <dt>Состояние</dt><dd>{availability}</dd>
 <dt>Платформа</dt><dd>{entry.info?.platform||'—'}</dd>
 <dt>Профиль сборки</dt><dd>{entry.info?.build||'—'}</dd>
 <dt>IoTManager</dt><dd>{entry.info?.firmware??'—'}</dd>
 <dt>MQTT Extended</dt><dd>{entry.info?.extendedVersion||'—'}</dd>
 <dt>Git-ревизия</dt><dd>{entry.info?.gitRevision||'—'}</dd>
 <dt>Возможности</dt><dd>{entry.info?.capabilities.join(', ')||'Classic'}</dd>
 <dt>Проверка ключа</dt><dd>{entry.info?.capabilities.includes('rpc-key-proof')?'Заявлена прошивкой · в PWA не проверена':'Не заявлена'}</dd>
 <dt>Удалённое администрирование</dt><dd>{entry.info?.capabilities.includes('rpc-disabled')?'Отключено прошивкой':'Недоступно в этой версии'}</dd>
 <dt>Последний heartbeat</dt><dd>{entry.heartbeatAt!=null?new Date(entry.heartbeatAt).toLocaleString():'—'}</dd>
 <dt>Свободная RAM (последний heartbeat)</dt><dd>{entry.heartbeat?.heap!=null?entry.heartbeat.heap.toLocaleString()+' байт':'—'}</dd>
 <dt>Uptime (последний heartbeat)</dt><dd>{entry.heartbeat?.uptime!=null?entry.heartbeat.uptime.toLocaleString()+' сек.':'—'}</dd>
</dl>
<p class="hint">Heartbeat каждые 15 секунд: задержка от 35 с, нет связи от 50 с. Для старых устройств остаётся HELLO каждые 60 с (окно 5 с). Если все известные устройства присылают heartbeat, периодический HELLO не нужен. Ручной HELLO обновляет виджеты и историю; во время запроса команды временно недоступны. Offline от LWT отличается от отсутствия ответа. Статус брокера не является статусом контроллера. Устаревшие retained-значения виджетов игнорируются. История графиков принимается при HELLO и последующих публикациях. Запись конфигурации через Classic отключена.</p>
<p class="hint">Сведения /info могут быть сохранены брокером. RAM и uptime относятся к последнему полученному heartbeat, а не обязательно к текущему состоянию. Свежая публикация /info обновляет имя. Изменение локального псевдонима сбрасывает сохранённое имя только в этом профиле. Новая публикация /info не является криптографическим подтверждением записи или полномочий. Удалённая запись пока отключена.</p>
</Panel>
<SettingsSafe scope={activeScope} root={activeOpts?.root}
 state={broker==='online'?entry.data.state:'broker_lost'}
 disabled={entry.info?.capabilities.includes('rpc-disabled') ?? false}/>
{/if}
{#if data.layout.length}
<Panel title="Управление MQTT">{#if !discovery&&!entry?.info?.name&&profileMatches&&savedProfile?.devices.some(d=>d.id===id)}<label>Локальное имя (старые прошивки) <input value={savedDevices.get(id)?.name||''} maxlength="80" on:change={e=>renameDevice(id,e.currentTarget.value)}/></label>{/if}<p class="hint">Управляющие виджеты доступны после получения их состояния. Кнопка действия не гарантирует ответ состояния. Права публикации задаются ACL брокера.</p></Panel>
{#if data.layout.some(w=>w.widget==='chart')}<Panel title="История графиков"><p class="hint">Точек в памяти: {chartView.count}. {chartView.truncated?'Старые точки обрезаны по лимиту. ':''}Данные получены от контроллера, полнота истории не гарантирована. {availability}. История не сохраняется при закрытии страницы. Выбор даты графика пока отключён.</p></Panel>{/if}
{/if}
</div>
{#if data.layout.length}
{#if controlIds.length}<p class="hint">Команды могут включить физическую нагрузку. Проверьте выбранный контроллер.</p>{/if}
<Dashboard bind:menu={mqttMenu} tabMenu storageKey={orderKey('classic',prefix+'/'+currentDevice,activeScope||savedProfile)} layout={chartView.layout} charts={chartView.charts} values={data.values} readOnly={true} {controlIds} onControl={control}/>{/if}
{/if}
</main>
<style>
 .connection-toggle{min-height:40px;margin-left:auto}
 button[aria-expanded=true]{background:#116964;border-color:#116964;color:white}
 .overview{display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px;padding:12px 14px;background:white;border:1px solid #dce4e9;border-radius:8px;margin-bottom:12px}
 .overview:focus{outline:none}
 .identity{flex:1 1 240px;min-width:0}
 .identity strong,.identity select{font-size:16px;font-weight:600;color:#263b47}
 .identity select{width:100%;min-height:40px}
 .device-state{margin-top:5px;font-size:14px}
 .device-state.live{color:#11664f}
 .quick{display:flex;flex-wrap:wrap;gap:6px}
 .quick button{min-height:40px;flex:auto}
 .sync{color:#52666d;margin:8px 0 12px}
 .local-view{min-height:44px;margin:0 8px 6px 0}
.device-info{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:.35rem 1rem;margin:.5rem 0;}
.device-info dt{font-weight:500;overflow-wrap:anywhere;}
.device-info dd{margin:0;overflow-wrap:anywhere;}
header{height:auto;min-height:48px;flex-wrap:wrap;padding-block:8px}
header .connection.online{color:#11664f}
header .connection:not(.online){color:#52666d}
header .connection.failed:not(.online){color:#b91c1c}
header .lab-label{display:inline;color:#52666d}
bdi{white-space:pre-wrap;overflow-wrap:anywhere}
main :global(button){max-width:100%;white-space:normal;overflow-wrap:anywhere}
main{overflow-wrap:anywhere}
@media(max-width:639px){
 header{gap:4px 10px}
 header strong{flex:1 1 94px;min-width:0}
 .connection-toggle{font-size:14px}
 .compact{display:none}
 header .lab-label{flex-basis:44%}
 header .connection{font-size:13px}
 .overview{gap:6px;padding:10px}
 .quick{width:100%}
 .quick button{font-size:13px;padding-inline:5px;min-height:44px;margin-block:0}
 main :global(button){min-height:44px;margin-block:3px}
 main :global(.setting-row input),main :global(.setting-row select){min-height:42px;min-width:0;font-size:16px}
}
</style>
