<script>
 import {onMount} from 'svelte';
 import {orderSource,reviewOrder,orderPreview} from '../lib/localOrderDraft.js';
 import {orderKey,saveDisplayOrder} from '../lib/displayOrder.js';
 import DraftPreview from './DraftPreview.svelte';

 export let snapshot,layout,order,onClose;
 let dialog,source,edits=new Map(),preview=null,error='',query='',onlyChanged=false;
 try{source=orderSource(snapshot,layout)}
 catch{error='Не удалось сопоставить элементы с панелью. Подключитесь к ESP заново.'}
 $: review=source&&reviewOrder(source,edits);
 $: changed=new Set(review?.changes.map(change=>change.id));
 $: term=query.trim().toLowerCase();
 $: visible=source?.rows.filter(row=>
  (!onlyChanged||changed.has(row.id)||review.invalid.has(row.id))&&
  (!term||[row.id,row.label,row.page,row.subtype].some(s=>s.toLowerCase().includes(term))));
 function edit(id,value){
  error='';
  edits=new Map(edits).set(id,value);
 }
 function reset(){
  edits=new Map();
  onlyChanged=false;
  query='';
  error='';
 }
 function apply(){
  if(!review?.ids||!review.changes.length)return;
  try{saveDisplayOrder(orderKey('esp',snapshot.root),review.ids)}
  catch{error='Не удалось сохранить порядок в браузере.';return}
  order=review.ids;
  dialog.close();
 }
 onMount(()=>dialog.showModal());
</script>

<dialog class="order-draft" aria-labelledby="draft-title" bind:this={dialog} on:close={onClose}>
 <div class="heading">
  <h2 id="draft-title">Черновик порядка</h2>
  <button on:click={()=>dialog.close()}>Отмена</button>
 </div>
 {#if source}
  <div class="body">
   <p>Меньшие числа идут первыми. При равных весах элементы сортируются по названию. Исходные значения взяты с ESP.</p>
   <div class="filters">
    <input type="search" placeholder="ID, название, вкладка" aria-label="Поиск в черновике" bind:value={query}/>
    <label><input type="checkbox" bind:checked={onlyChanged}/> Только изменения</label>
   </div>
   <div class="grid titles"><span>Элемент</span><span>На ESP</span><span>Черновик</span></div>
   {#each visible as row (row.id)}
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
   {:else}
    <p>{onlyChanged?'Нет изменений по этому фильтру.':'Нет совпадений.'}</p>
   {/each}
  </div>
  <div class="draft-footer">
   <div class="summary">
    <span role="status">Изменено · {changed.size} из {source.rows.length}</span>
    <button on:click={reset} disabled={!edits.size}>Сбросить черновик</button>
   </div>
   {#if review.invalid.size}
    <p class="invalid" role="alert">Исправьте значения порядка · {review.invalid.size}</p>
   {:else}
    <p>В браузере сохранится только расположение элементов. Веса на ESP не изменятся.</p>
   {/if}
   <div class="buttons">
    <button disabled={!review.ids} on:click={()=>preview=orderPreview(source,review)} aria-haspopup="dialog">Предпросмотр панели</button>
    <button class="primary" disabled={!review.ids||!changed.size} on:click={apply}>Применить в браузере</button>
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
 .buttons button{flex:1}
 .primary{background:#116964;color:white;border-color:#116964}
 button:disabled{opacity:.5}
 @media(max-width:480px){
  .heading,.body,.draft-footer{padding:8px}
  button,.summary{font-size:14px;padding:4px}
  .grid{gap:5px;padding:6px 2px}
  .summary{padding:0}
 }
 @media(max-height:520px){
  .order-draft[open]{display:block;overflow:auto}
  .body{overflow:visible}
 }
</style>
