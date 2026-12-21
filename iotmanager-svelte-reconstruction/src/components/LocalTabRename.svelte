<script>
 import {onMount} from 'svelte';
 import {inspectDeviceName,nameLimit} from '../lib/settingsName.js';
 import {presentationOrder,saveDisplayOrder} from '../lib/displayOrder.js';
 import {orderSource,planTabRename,orderPreview} from '../lib/localOrderDraft.js';
 import DraftPreview from './DraftPreview.svelte';

 export let snapshot,layout,storageKey,selected,order,fields,pageOrder,onClose,onApply;
 let dialog,input,source,preview,error='',name=selected==='Без вкладки'?'':selected;
 try{source=orderSource(snapshot,layout)}
 catch{error='Не удалось сопоставить элементы с панелью. Подключитесь к ESP заново.'}
 $: plan=source&&planTabRename(source,fields,pageOrder,selected,name);
 $: bytes=inspectDeviceName(name).bytes;
 function compare(){
  if(!plan?.overrides)return;
  const panel=(overrides,pages)=>orderPreview(source,{ids:order,overrides},pages).draft;
  preview={original:panel(fields,pageOrder),draft:panel(plan.overrides,plan.pages)};
 }
 function apply(){
  if(!plan?.overrides)return;
  try{saveDisplayOrder(storageKey,order,plan.overrides,plan.pages)}
  catch{error='Не удалось сохранить изменения в браузере.';return}
  dialog.close();
  onApply(plan,name);
 }
 onMount(()=>{
  dialog.showModal();
  input?.focus();
  input?.select();
 });
</script>

<dialog class="tab-rename" bind:this={dialog} aria-labelledby="rename-title" on:close={onClose}>
 <h2 id="rename-title">Переименовать вкладку</h2>
 {#if plan}
  <p>Вкладка «<bdi>{selected}</bdi>» сохранит место № {plan.position} в меню.</p>
  <label>Новое название
   <input bind:this={input} bind:value={name} autocomplete="off" aria-invalid={!!plan.issue}
    aria-describedby="rename-info" on:input={()=>error=''}/>
  </label>
  <div id="rename-info" aria-live="polite">
   <small>{bytes} из {nameLimit} байт</small>
   {#if plan.issue}<div class="issue">{plan.issue}</div>{/if}
  </div>
  <h3>Все элементы вкладки · {plan.affected.length}</h3>
  <ul>
   {#each presentationOrder(plan.affected,order) as row (row.id)}
    <li><bdi>{row.label||row.id}</bdi> {#if row.label}<small>{row.id}</small>{/if}{#if !row.widget} · без виджета{/if}</li>
   {/each}
  </ul>
  <p>Изменится только вид панели в этом браузере. Настройки ESP останутся прежними.</p>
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
 input{box-sizing:border-box;width:100%;font-size:16px;margin:5px 0;padding:9px;border:1px solid #849da5;border-radius:6px}
 small{color:#506775}
 .issue{color:#a32c26}
 ul{list-style:none;margin:0;padding:0;max-height:26dvh;overflow:auto;border-block:1px solid #dbe6e8}
 li{padding:7px 4px}
 li+li{border-top:1px solid #edf1f2}
 .actions{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}
 button{min-height:42px;border-radius:6px;padding:7px 10px;border:1px solid #9db4ba;background:white;color:#145856}
 .primary{background:#116964;color:white;border-color:#116964}
 button:disabled{opacity:.5}
 @media(max-width:520px){button{flex:1 1 100%}}
</style>
