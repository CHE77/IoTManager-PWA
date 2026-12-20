<script>
 import {onDestroy} from 'svelte';
 import Panel from './Panel.svelte';
 import Dashboard from './Dashboard.svelte';
 import LocalConfigurator from './LocalConfigurator.svelte';
 import {LocalTransport} from '../lib/localConfig.js';
 import {localDashboardUrl} from '../lib/target.js';
 import {layoutRoot,orderKey,readPresentation,displayLayout} from '../lib/displayOrder.js';
 import {chartPacket,mergeChart} from '../lib/charts.js';

 export let dashboard=null;
 let configuring=false,reading=false;
 // Re-read local overrides when returning from the configurator.
 $: key=layout?orderKey('esp',layoutRoot(layout)):'';
 $: shown=layout&&!configuring?displayLayout(layout,readPresentation(key).fields):[];
 let address='',transport=null,layout=null,values={},charts={},error='';
 function disconnect(){
  const previous=transport;
  transport=null;
  configuring=false;
  reading=false;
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
  }catch{
   if(current!==transport)return;
   disconnect();
   error='Не удалось получить панель. Проверьте адрес и доступ к локальной сети.';
  }
 }
 onDestroy(disconnect);
</script>
<svelte:window on:pagehide={disconnect}/>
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
 {#if layout}
  <nav aria-label="Разделы ESP">
   <button aria-pressed={!configuring} disabled={reading} on:click={()=>configuring=false}>Панель</button>
   <button aria-pressed={configuring} disabled={reading} on:click={()=>configuring=true}>Конфигуратор</button>
  </nav>
 {:else}
  <p class="hint">Прямое подключение к ESP через WebSocket, порт 81. Только просмотр. Порядок можно изменить в этом браузере.</p>
 {/if}
 {#if error}<p role="alert" class="error">{error}</p>
 {:else if transport&&!layout}<p role="status">Загрузка панели…</p>{/if}
</Panel>
{#if layout&&configuring}
 <LocalConfigurator {transport} {layout} {address} onBusy={value=>reading=value}/>
{:else if layout}
 <Dashboard bind:this={dashboard} tabMenu layout={shown} {values} {charts} readOnly storageKey={key}/>
{/if}
<style>
 nav{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
 nav button[aria-pressed=true]{color:white;background:#116964;border-color:#116964}
 form,label{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
 label{min-width:0}
 button,input{min-height:44px;font-size:16px;max-width:100%;min-width:0}
 input{width:180px}
</style>
