<script>
 import {onMount,getContext} from 'svelte';
 import {viewChange} from '../lib/localViewHistory.js';
 const changeView=getContext(viewChange);
 import {orderSource,reviewOrder,orderPreview} from '../lib/localOrderDraft.js';
 import {displayRow,displayTab,orderKey,presentationOrder,saveDisplayOrder} from '../lib/displayOrder.js';
 import DraftPreview from './DraftPreview.svelte';

 export let snapshot,layout,order,fields,onClose,selected='',pageOrder=[];
 // Membership follows the saved presentation when the dialog opens.
 const members=selected?new Set(snapshot.rows
  .filter(row=>displayTab(displayRow(row,fields))===selected)
  .map(row=>row.id)):null;
 const editable=presentationOrder(snapshot.rows,order).filter(row=>!members||members.has(row.id));
 let captions=new Map(fields),editingText=false;
 $: tabs=[...new Set([...snapshot.rows.map(row=>row.page),...Array.from(captions.values(),v=>v.page)].filter(Boolean))].sort();
 let dialog,source,edits=new Map(),preview=null,error='',query='',onlyChanged=false;
 try{source=orderSource(snapshot,layout)}
 catch{error='Не удалось сопоставить элементы с панелью. Подключитесь к ESP заново.'}
 $: review=source&&reviewOrder(source,edits,captions,order,members);
 $: changed=new Set(review?.changes.map(change=>change.id));
 $: term=query.trim().toLowerCase();
 $: visible=editable.filter(row=>
  (!onlyChanged||changed.has(row.id)||review.invalid.has(row.id)||review.invalidText.has(row.id))&&
  (!term||[row.id,row.label,row.page,row.subtype,captions.get(row.id)?.descr,captions.get(row.id)?.page].some(s=>s?.toLowerCase().includes(term))));
 function edit(id,value){
  error='';
  edits=new Map(edits).set(id,value);
 }
 function caption(row,prop,value){
  error='';
  captions=new Map(captions).set(row.id,{...captions.get(row.id),widget:row.widget,[prop]:value});
 }
 function reset(){
  captions=new Map(fields);
  edits=new Map();
  onlyChanged=false;
  query='';
  error='';
 }
 function different(next,saved){
  if(next.size!==saved.size)return true;
  for(const [id,patch] of next){
   const original=saved.get(id);
   if(!original||original.widget!==patch.widget||original.descr!==patch.descr||original.page!==patch.page)return true;
  }
  return false;
 }
 $: canApply=review?.ids&&(review.changes.some(change=>!change.field)||different(review.overrides,fields));
 function apply(){
  if(!review?.ids||!canApply)return;
  const key=orderKey('esp',snapshot.root);
  try{changeView(key,'Черновик панели',()=>saveDisplayOrder(key,review.ids,review.overrides))}
  catch{error='Не удалось сохранить вид панели в браузере.';return}
  fields=review.overrides;
  order=review.ids;
  dialog.close();
 }
 onMount(()=>dialog.showModal());
</script>

<dialog class="order-draft" aria-labelledby="draft-title" bind:this={dialog} on:close={onClose}>
 <div class="heading">
  <h2 id="draft-title">Черновик панели</h2>
  <button on:click={()=>dialog.close()}>Отмена</button>
 </div>
 {#if source}
  <div class="body">
   {#if selected}
    <p>Вкладка «<bdi>{selected}</bdi>» · {editable.length} из {snapshot.rows.length}. Позиции остальных элементов сохранятся.</p>
   {/if}
   <div class="modes">
    <button aria-pressed={!editingText} on:click={()=>editingText=false}>Порядок</button>
    <button aria-pressed={editingText} on:click={()=>editingText=true}>Названия и вкладки</button>
   </div>
   {#if editingText}
    <p>Выберите вкладку или введите новую. Очистите поле, чтобы убрать элемент из вкладки. Значения с ESP показаны под полями.</p>
    <datalist id="local-tabs">{#each tabs as page}<option value={page}></option>{/each}</datalist>
   {:else}
    <p>Меньшие числа идут первыми. При равных весах элементы сортируются по названию.</p>
   {/if}
   <div class="filters">
    <input type="search" placeholder="ID, название, вкладка" aria-label="Поиск в черновике" bind:value={query}/>
    <label><input type="checkbox" bind:checked={onlyChanged}/> Только изменения</label>
   </div>
   {#if !editingText}<div class="grid titles"><span>Элемент</span><span>На ESP</span><span>Черновик</span></div>{/if}
   {#each visible as row (row.id)}
    {#if editingText}
     <div class="entry captions" class:modified={changed.has(row.id)}>
      <strong>{row.id} · {row.subtype}</strong>
      <label>Название
       <input aria-label={'Название '+row.id} autocomplete="off" value={captions.get(row.id)?.descr??row.descr}
        on:input={e=>caption(row,'descr',e.currentTarget.value)}/>
       <small>На ESP · {row.descr||'Без названия'}</small>
      </label>
      {#if row.widget}
       <label>Вкладка
        <input aria-label={'Вкладка '+row.id} list="local-tabs" autocomplete="off" value={captions.get(row.id)?.page??row.page}
         on:input={e=>caption(row,'page',e.currentTarget.value)}/>
        <small>На ESP · {row.page||'Без вкладки'}</small>
       </label>
      {:else}
       <small>Без виджета</small>
      {/if}
      {#if review.invalidText.has(row.id)}<small class="invalid">До 96 байт UTF-8, без управляющих символов и пробелов по краям.</small>{/if}
     </div>
    {:else}
    <div class="grid entry" class:modified={changed.has(row.id)}>
     <div>
      <strong>{row.label||row.id}</strong>
      <small>{row.id} · {row.widget?(row.page||'Без вкладки'):'Без виджета'}</small>
     </div>
     <span>{row.order}</span>
     <input type="text" inputmode="decimal" autocomplete="off" aria-label={'Порядок '+row.id}
      aria-invalid={review.invalid.has(row.id)} value={edits.get(row.id)??row.order}
      on:input={e=>edit(row.id,e.currentTarget.value)}/>
     {#if review.invalid.has(row.id)}<small class="invalid">Введите число для {row.id}</small>{/if}
    </div>
    {/if}
   {:else}
    <p>{onlyChanged?'Нет изменений по этому фильтру.':'Нет совпадений.'}</p>
   {/each}
  </div>
  <div class="draft-footer">
   <div class="summary">
    <span role="status">Изменено · {editable.filter(row=>changed.has(row.id)).length} из {editable.length}</span>
    <button on:click={reset} disabled={!edits.size&&captions.size===0&&fields.size===0}>Сбросить черновик</button>
   </div>
   {#if review.invalid.size}
    <p class="invalid" role="alert">Исправьте значения порядка · {review.invalid.size}</p>
   {:else if review.invalidText.size}
    <p class="invalid" role="alert">Проверьте названия и вкладки · {review.invalidText.size}</p>
   {:else}
    <p>Изменения сохранятся только в этом браузере. Настройки ESP останутся прежними.</p>
   {/if}
   <div class="buttons">
    <button disabled={!review.ids} on:click={()=>preview=orderPreview(source,review,pageOrder)} aria-haspopup="dialog">Предпросмотр панели</button>
    <button class="primary" disabled={!canApply} on:click={apply}>Применить в браузере</button>
   </div>
  </div>
 {/if}
 {#if error}<p class="invalid" role="alert">{error}</p>{/if}
 {#if preview}<DraftPreview {preview} onClose={()=>preview=null}/>{/if}
</dialog>

<style>
 .order-draft{padding:0;max-height:92dvh;width:min(680px,96vw);max-width:96vw;border:none;border-radius:12px;color:#213b46;overflow-wrap:anywhere}
 .order-draft[open]{display:flex;flex-direction:column}
 .order-draft::backdrop{background:#182a3980}
 .heading,.body,.draft-footer{padding:10px 16px}
 .heading,.summary,.buttons,.filters,label{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
 h2{margin:0;font-size:19px}
 .heading,.draft-footer{background:#f1f7f7}
 .body{overflow:auto;overscroll-behavior:contain}
 .grid{display:grid;grid-template-columns:minmax(0,1fr) 15% 24%;align-items:center;gap:8px;padding:6px}
 .titles{font-size:14px;position:sticky;top:-10px;background:white;color:#395c63}
 .entry{border-top:1px solid #dce5e7}
 small{display:block;color:#516773}
 .modified{background:#e8f6f2}
 .invalid{color:#a32c26;padding:4px;grid-column:1/-1}
 p{margin:4px 0 10px;font-size:14px}
 button,input{font-size:15px;min-height:44px;min-width:0;height:auto;white-space:normal;max-width:100%}
 input{font-size:16px}
 input[aria-invalid=true]{border:2px solid #a32c26}
 .filters input[type=search]{flex:1 1 210px}
 .buttons button,.modes button{flex:1}
 .modes{display:flex;gap:6px}
 .modes button[aria-pressed=true]{color:white;background:#116964}
 .captions{padding:10px 6px;display:grid;grid-template-columns:1fr 1fr;gap:6px 14px}
 .captions strong{grid-column:1/-1}
 .captions label{display:grid;gap:4px;min-width:0;grid-template-columns:minmax(0,1fr)}
 .captions input{width:100%}
 .primary{background:#116964;color:white;border-color:#116964}
 button:disabled{opacity:.5}
 @media(max-width:480px){
  .heading,.body,.draft-footer{padding:8px}
  button,.summary{font-size:14px;padding:4px}
  .captions{grid-template-columns:minmax(0,1fr)}
  .grid{gap:5px;padding:6px 2px}
  .summary{padding:0}
 }
 @media(max-height:520px){
  .order-draft[open]{display:block;overflow:auto}
  .body{overflow:visible}
 }
</style>
