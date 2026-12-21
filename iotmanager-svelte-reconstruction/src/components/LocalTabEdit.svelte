<script>
 import {onMount,getContext} from 'svelte';
 import {viewChange} from '../lib/localViewHistory.js';
 const changeView=getContext(viewChange);
 import {inspectDeviceName,nameLimit} from '../lib/settingsName.js';
 import {displayTab,presentationOrder,saveDisplayOrder} from '../lib/displayOrder.js';
 import {orderSource,planTabRename,planTabMove,orderPreview} from '../lib/localOrderDraft.js';
 import DraftPreview from './DraftPreview.svelte';

 export let snapshot,layout,storageKey,selected,order,fields,pageOrder,onClose,onApply;
 export let members,pages;
 let dialog,input,source,preview,error='',destination=null;
 let name=members||selected==='Без вкладки'?'':selected;
 $: target=members&&destination!==''?destination:name;
 try{source=orderSource(snapshot,layout)}
 catch{error='Не удалось сопоставить элементы с панелью. Подключитесь к ESP заново.'}
 $: plan=source&&(members?planTabMove(source,fields,pageOrder,members,target,destination==='')
  :planTabRename(source,fields,pageOrder,selected,name));
 $: bytes=inspectDeviceName(name).bytes;
 function compare(){
  if(!plan?.overrides)return;
  const panel=(overrides,pages)=>orderPreview(source,{ids:order,overrides},pages).draft;
  preview={original:panel(fields,pageOrder),draft:panel(plan.overrides,plan.pages)};
 }
 function apply(){
  if(!plan?.overrides)return;
  try{
   changeView(storageKey,members?'Перенос элементов':'Переименование вкладки',
    ()=>saveDisplayOrder(storageKey,order,plan.overrides,plan.pages));
  }
  catch{error='Не удалось сохранить изменения в браузере.';return}
  dialog.close();
  onApply(plan,target);
 }
 onMount(()=>{
  dialog.showModal();
  input?.focus();
  input?.select();
 });
</script>

<dialog class:tab-rename={!members} class:tab-move={!!members} bind:this={dialog} aria-labelledby="rename-title" on:close={onClose}>
 <h2 id="rename-title">{members?'Перенести элементы':'Переименовать вкладку'}</h2>
 {#if plan}
  {#if members}
   <label>Куда перенести
    <select bind:value={destination} aria-describedby="rename-info" on:change={()=>error=''}>
     <option value={null} disabled>Выберите вкладку</option>
     <option value="">＋ Новая вкладка</option>
     {#each pages as page}<option value={page}>{page}</option>{/each}
    </select>
   </label>
  {:else}
   <p>Вкладка «<bdi>{selected}</bdi>» сохранит место № {plan.position} в меню.</p>
  {/if}
  {#if !members||destination===''}
   <label>Новое название
    <input bind:this={input} bind:value={name} autocomplete="off" aria-invalid={!!plan.issue}
     aria-describedby="rename-info" on:input={()=>error=''}/>
   </label>
  {/if}
  <div id="rename-info" aria-live="polite">
   {#if !members||destination===''}<small>{bytes} из {nameLimit} байт</small>{/if}
   {#if plan.issue}<div class="issue">{plan.issue}</div>{/if}
   {#if members&&plan.overrides&&members.size>plan.affected.length}
    <small>Уже на этой вкладке · {members.size-plan.affected.length}</small>
   {/if}
  </div>
  <h3>{members?(plan.overrides?'Будут перенесены':'Выбрано'):'Все элементы вкладки'} · {plan.affected.length}</h3>
  <ul>
   {#each presentationOrder(plan.affected,order) as row (row.id)}
    <li><bdi>{row.label||row.id}</bdi> {#if row.label}<small>{row.id}</small>{/if}{#if !row.widget} · без виджета{/if}
     {#if members}<small class="from">Вкладка · <bdi>{displayTab(row)}</bdi></small>{/if}
    </li>
   {/each}
  </ul>
  <p>Только в этом браузере. Настройки ESP не изменятся.</p>
 {/if}
 {#if error}<p role="alert" class="issue">{error}</p>{/if}
 <div class="actions">
  <button on:click={()=>dialog.close()}>Отмена</button>
  {#if plan}
   <button disabled={!plan.overrides} on:click={compare} aria-haspopup="dialog">Предпросмотр панели</button>
   <button class="primary" disabled={!plan.overrides} on:click={apply}>Применить в браузере</button>
  {/if}
 </div>
 {#if preview}<DraftPreview {preview} onClose={()=>preview=null}/>{/if}
</dialog>

<style>
 dialog{box-sizing:border-box;width:min(570px,96vw);max-width:96vw;max-height:94dvh;border:none;border-radius:12px;padding:clamp(12px,3vw,20px);color:#203846;overflow-wrap:anywhere}
 dialog::backdrop{background:#102b3c80}
 h2{font-size:1.2rem;margin:0}
 p,h3{font-size:.94rem;margin:12px 0}
 label{display:block;font-weight:600}
 .from{display:block}
 select{margin-top:8px}
 input,select{box-sizing:border-box;width:100%;font-size:16px;margin:5px 0;padding:9px;border:1px solid #849da5;border-radius:6px}
 small{color:#506775}
 .issue{color:#a32c26}
 ul{list-style:none;margin:0;padding:0;max-height:26dvh;overflow:auto;border-block:1px solid #dbe6e8}
 li{padding:7px 4px}
 li+li{border-top:1px solid #edf1f2}
 .actions{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}
 button{min-height:42px;border-radius:6px;padding:7px 10px;border:1px solid #9db4ba;background:white;color:#145856}
 .primary{background:#116964;color:white;border-color:#116964}
 button:disabled{opacity:.5}
 @media(max-width:520px){
  h2{margin:0 0 8px}
  p,h3{margin:8px 0}
  .actions{gap:6px}
  button{flex:1 1 100%;margin:0}
 }
</style>
