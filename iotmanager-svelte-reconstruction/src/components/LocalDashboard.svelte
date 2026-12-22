<script>
 import {viewChange,captureChange,undoChange} from '../lib/localViewHistory.js';
 import {onDestroy,tick,setContext} from 'svelte';
 import Panel from './Panel.svelte';
 import Dashboard from './Dashboard.svelte';
 import LocalConfigurator from './LocalConfigurator.svelte';
 import LocalScenario from './LocalScenario.svelte';
 import {LocalTransport} from '../lib/localConfig.js';
 import {localDashboardUrl} from '../lib/target.js';
 import {layoutRoot,orderKey,readPresentation,displayLayout} from '../lib/displayOrder.js';
 import {chartPacket,mergeChart} from '../lib/charts.js';

 export let menu=null,connected=false,connectionOpen=false,onBack;
 let configuring=false,reading=false,selected='',overview;
 let configurator,configKey='',last=null,undoError='',revision=0;
 $: activeKey=configuring?configKey:key;
 setContext(viewChange,(storageKey,label,write)=>{
  const change=captureChange(storageKey,write);
  if(change)last={change,label,selected};
  undoError='';
 });
 function undo(){
  if(!last||!activeKey||reading)return;
  try{
   if(!undoChange(activeKey,last.change)){
    last=null;
    undoError='Вид изменён в другом окне. Откройте панель заново.';
    return;
   }
  }catch{
   undoError='Не удалось восстановить вид в браузере. Повторите попытку.';
   return;
  }
  selected=last.selected;
  last=null;
  undoError='';
  if(configuring)configurator.restoreView();
  else{
   shown=displayLayout(layout,readPresentation(key).fields);
   revision++;
  }
 }
 $: connected=layout!==null;
 function changeSection(next){
  undoError='';
  connectionOpen=false;
  configuring=next;
  window.scrollTo(0,0);
 }
 // Re-read local overrides when returning from the configurator.
 $: key=layout?orderKey('esp',layoutRoot(layout)):'';
 $: shown=layout&&!configuring?displayLayout(layout,readPresentation(key).fields):[];
 let address='',transport=null,layout=null,values={},charts={},error='';
 let scenario=null,scenarioWindow;
 function openScenario(snapshot,rows){
  scenario={snapshot,rows};
 }
 async function readScenario(){
  const current=transport;
  if(!current||reading)throw Error('Чтение с ESP сейчас недоступно.');
  reading=true;
  try{
   const file=await current.readScenario(layout,scenario.snapshot);
   return {file,preview:current.previewSources.get(file)};
  }finally{
   if(current===transport)reading=false;
  }
 }
 function disconnect(){
  // Keep an open document usable after link loss, without the live session.
  if(!scenarioWindow?.hasContent())scenario=null;
  last=null;
  undoError='';
  const previous=transport;
  transport=null;
  configuring=false;
  reading=false;
  connectionOpen=false;
  selected='';
  previous?.close();
  layout=null;
  values={};
  charts={};
 }
 async function connect(){
  if(transport)return;
  error='';
  const url=localDashboardUrl(address);
  if(!url){error='Введите локальный IPv4-адрес контроллера.';return}
  const current=new LocalTransport(url);
  transport=current;
  current.subscribe(msg=>{
   if(current!==transport)return;
   const {header,data}=msg;
   if(header==='connection'&&data==='offline'){
    disconnect();
    error='Соединение с контроллером закрыто.';
   }else if(header==='params')values={...values,...data};
   else if(header==='status')values={...values,[String(data.topic).split('/').pop()]:data.status};
   else if(header==='charta'||header==='chartb'){
    try{
     const packet=chartPacket(msg);
     charts={...charts,[packet.topic]:mergeChart(charts[packet.topic],packet)};
    }catch{error='Не удалось прочитать историю графика.'}
   }else if(header==='error')error='Не удалось прочитать ответ контроллера.';
  });
  try{
   const result=await current.request('/',['layout']);
   if(current!==transport)return;
   if(!Array.isArray(result.layout)||result.layout.some(w=>!w||typeof w.topic!=='string'))throw Error();
   layout=result.layout;
   // ESP sends a separate params frame for each item, possibly none.
   current.send('/params');
   current.send('/charts');
   await tick();
   if(current===transport){
    overview?.focus({preventScroll:true});
    window.scrollTo(0,0);
   }
  }catch{
   if(current!==transport)return;
   disconnect();
   error='Не удалось получить панель. Проверьте адрес и доступ к локальной сети.';
  }
 }
 onDestroy(disconnect);
</script>
<svelte:window on:pagehide={disconnect}/>
{#if error}<p role="alert" class="error">{error}</p>{/if}
<div id="connection-settings" hidden={connected&&!connectionOpen}>
<Panel title="Локальная сеть">
 <form on:submit|preventDefault={connect}>
  <label>IP контроллера
   <input bind:value={address} disabled={!!transport} required placeholder="192.168.1.100" maxlength="15" autocomplete="off"/>
  </label>
  {#if transport}
   <button type="button" on:click={disconnect}>Отключить ESP</button>
  {:else}
   <button type="submit">Открыть панель</button>
  {/if}
 </form>
 <p class="hint">Прямое подключение к ESP через WebSocket, порт 81. Изменения вида панели сохраняются в этом браузере. При возврате к MQTT соединение с ESP закрывается.</p>
 {#if transport&&!layout}<p role="status">Загрузка панели…</p>{/if}
</Panel>
</div>
{#if connected}
 <section class="overview" aria-label="Панель ESP" tabindex="-1" bind:this={overview}>
  <div class="identity"><strong>ESP · <bdi>{address.trim()}</bdi></strong><span>Только чтение</span></div>
  <nav aria-label="Разделы ESP">
   <button aria-pressed={!configuring} disabled={reading} on:click={()=>changeSection(false)}>Панель</button>
   <button aria-pressed={configuring} disabled={reading} on:click={()=>changeSection(true)}>Конфигуратор</button>
   <button aria-label="Вернуться к MQTT" on:click={onBack}>MQTT</button>
  </nav>
  {#if last&&activeKey===last.change.key&&!reading}
   <div class="undo">
    <span role="status">{last.label}</span>
    <button on:click={undo}>Отменить изменение</button>
   </div>
  {/if}
  {#if undoError}<p role="alert" class="error">{undoError}</p>{/if}
 </section>
{/if}
{#if scenario}
 <LocalScenario bind:this={scenarioWindow} rows={scenario.rows} controller={scenario.snapshot.id}
  {connected} {readScenario} onClose={()=>scenario=null}/>
{/if}
{#if layout&&configuring}
 <LocalConfigurator bind:this={configurator} bind:undoKey={configKey} bind:menu bind:selected {transport} {layout} {address} onScenario={openScenario} onBusy={value=>reading=value}/>
{:else if layout}
 {#key revision}
  <Dashboard bind:menu bind:selected tabMenu layout={shown} {values} {charts} readOnly storageKey={key}/>
 {/key}
{/if}
<style>
 .overview{display:flex;align-items:center;flex-wrap:wrap;gap:10px 20px;padding:12px 14px;background:#fff;border:1px solid #dce4e9;border-radius:8px;margin-bottom:12px}
 .undo{display:flex;flex:1 1 auto;align-items:center;justify-content:flex-end;gap:6px 12px;flex-wrap:wrap;font-size:14px;color:#24535d}
 .undo button{color:#116964;border-color:#82aaa7}
 .overview:focus{outline:none}
 .identity{flex:1 1 220px;display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px;font-size:13px}
 .identity strong{color:#263b47;font-size:16px}
 nav{display:flex;flex-wrap:wrap;gap:6px}
 nav button{flex:auto}
 @media(max-width:639px){
  .overview{gap:6px;padding:10px}
  .undo{justify-content:space-between;font-size:13px}
  .undo button{font-size:13px;padding-inline:6px;margin:0}
  .identity{justify-content:space-between}
  nav{width:100%}
  nav button{font-size:13px;padding-inline:5px;margin-block:0}
 }
 nav button[aria-pressed=true]{color:white;background:#116964;border-color:#116964}
 form,label{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
 label{min-width:0}
 button,input{min-height:44px;font-size:16px;max-width:100%;min-width:0}
 input{width:180px}
</style>
