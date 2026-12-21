<script>
 import {getContext,onMount,onDestroy} from 'svelte';
 import {viewChange} from '../lib/localViewHistory.js';
 import {displayTab,readPresentation,readPageOrder,saveDisplayOrder} from '../lib/displayOrder.js';
 import {orderSource,orderPreview} from '../lib/localOrderDraft.js';
 import {exportView,importView,compareViews} from '../lib/localViewFile.js';
 import DraftPreview from './DraftPreview.svelte';

 export let snapshot,layout,storageKey,order,fields,pageOrder,onClose,onApply;
 const changeView=getContext(viewChange);
 const current={ids:order,fields,pages:pageOrder};
 let dialog,source,preview,next,review,picker,fileName='',reading=false,error='',version=0;
 try{source=orderSource(snapshot,layout)}
 catch{error='Не удалось сопоставить элементы с панелью. Подключитесь к ESP заново.'}
 onMount(()=>dialog.showModal());
 onDestroy(()=>{version++});

 function download(){
  try{
   const blob=new Blob([exportView(snapshot,current)],{type:'application/json'});
   const url=URL.createObjectURL(blob);
   const a=document.createElement('a');
   a.href=url;
   a.download='iotmanager-view-'+snapshot.id.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,64)+'.json';
   try{a.click()}finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
  }catch{error='Не удалось сохранить файл вида панели.'}
 }

 async function load(event){
  const input=event.currentTarget,file=input.files[0];
  if(!file)return;
  const request=++version;
  fileName=file.name;
  input.value='';
  reading=true;
  error='';
  review=null;
  next=null;
  try{
   const result=await importView(snapshot,file);
   if(request!==version)return;
   review=compareViews(snapshot,current,result);
   next=result;
  }catch(e){if(request===version)error=e.message}
  finally{if(request===version)reading=false}
 }
 function compare(){
  const panel=view=>orderPreview(source,{ids:view.ids,overrides:view.fields},view.pages).draft;
  preview={original:panel(current),draft:panel(next)};
 }
 function apply(){
  if(!next||!review||review.same||reading)return;
  try{
   const saved=readPresentation(storageKey);
   if(!compareViews(snapshot,current,{...saved,pages:readPageOrder(storageKey)}).same){
    next=null;
    review=null;
    error='Вид изменён в другом окне. Обновите конфигурацию и выберите файл заново.';
    return;
   }
   changeView(storageKey,'Импорт вида',()=>saveDisplayOrder(storageKey,next.ids,next.fields,next.pages));
  }catch{error='Не удалось сохранить вид в браузере. Повторите попытку.';return}
  dialog.close();
  onApply();
 }
</script>

<dialog class="view-file" bind:this={dialog} aria-labelledby="view-title" on:close={onClose}>
 <h2 id="view-title">Файл вида панели</h2>
 {#if source}
  <p>Контроллер <bdi>{snapshot.id}</bdi> · элементов {snapshot.rows.length}</p>
  {#if !review}
   <p>Файл содержит ID, типы виджетов, локальные названия и порядок на всех вкладках. Показания и настройки ESP в него не входят.</p>
   <button on:click={download}>Скачать текущий вид</button>
  {/if}
  <div class="picker">
   <input hidden bind:this={picker} type="file" accept=".json,application/json" on:change={load}/>
   <button on:click={()=>picker.click()}>{fileName?'Выбрать другой файл':'Загрузить вид из файла'}</button>
   <small><bdi>{fileName||'JSON до 2 МБ для этого контроллера'}</bdi></small>
  </div>
  {#if reading}<p role="status">Проверка файла…</p>{/if}
  {#if review}
   {#if review.same}
    <p role="status">Этот вид уже используется.</p>
   {:else}
    <p class="summary" role="status">Элементов с изменениями · {review.changes.length} из {snapshot.rows.length}</p>
    {#if JSON.stringify(review.tabs)!==JSON.stringify(review.previousTabs)}
     <div class="tabs">Вкладки сейчас · {review.previousTabs.join(' → ')}<br/>После импорта · {review.tabs.join(' → ')}</div>
    {/if}
    {#if review.changes.length}
     <ol>
      {#each review.changes as change (change.after.id)}
       <li>
        <strong><bdi>{change.after.id}</bdi></strong>{#if !change.after.widget} · без виджета{/if}
        <div>Было · № {change.from} · <bdi>{change.before.descr||change.before.id}</bdi> · <bdi>{displayTab(change.before)}</bdi></div>
        <div>Станет · № {change.to} · <bdi>{change.after.descr||change.after.id}</bdi> · <bdi>{displayTab(change.after)}</bdi></div>
       </li>
      {/each}
     </ol>
    {/if}
    <p>Импорт заменит вид в браузере. Настройки ESP не изменятся.</p>
   {/if}
  {/if}
 {/if}
 {#if error}<p role="alert">{error}</p>{/if}
 <div class="actions">
  <button on:click={()=>dialog.close()}>Отмена</button>
  {#if review&&!review.same}
   <button on:click={compare} aria-haspopup="dialog">Предпросмотр панели</button>
   <button class="primary" on:click={apply}>Применить в браузере</button>
  {/if}
 </div>
 {#if preview}<DraftPreview {preview} onClose={()=>preview=null}/>{/if}
</dialog>

<style>
 dialog{box-sizing:border-box;width:min(600px,96vw);max-width:96vw;max-height:94dvh;border:none;border-radius:12px;padding:clamp(12px,3vw,20px);color:#203846;overflow-wrap:anywhere}
 dialog::backdrop{background:#102b3c80}
 h2{margin:0;font-size:1.2rem}
 p{margin:10px 0}
 .picker{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px;margin-top:10px}
 .picker small{min-width:0}
 input[hidden]{display:none}
 button{border:1px solid #9db4ba;background:white;color:#145856;border-radius:6px;padding:7px 10px;min-height:42px;margin:0}
 small{color:#506775}
 .summary{font-weight:600;color:#116964}
 ol,.tabs{list-style:none;max-height:25dvh;overflow:auto;padding:0;margin:8px 0}
 li{padding:7px 4px;border-top:1px solid #dbe6e8}
 li div{margin-top:3px}
 li div:last-child{color:#116964}
 [role=alert]{color:#a32c26}
 .actions{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:12px}
 .primary{background:#116964;color:white;border-color:#116964}
 @media(max-width:540px){
  dialog{font-size:14px}
  h2{margin:0}
  p,.tabs,ol{margin:6px 0}
  ol{max-height:20dvh}
  button{width:100%}
  .actions{gap:6px}
 }
</style>
