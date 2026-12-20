<script>
 import {tick} from 'svelte';
 import {ordered,validOrder,mergeOrder} from '../lib/displayOrder.js';
 export let items,order=[],storageKey='',grouped=false;
 let loaded='',dialog,editing=null,error='',notice='',source='';
 $: ids=items.map(item=>item.id);
 $: if(loaded!==storageKey){
  loaded=storageKey;
  order=[];
  error='';
  if(storageKey){
   try{
    const saved=JSON.parse(localStorage.getItem(storageKey));
    if(validOrder(saved))order=saved;
   }catch{/* Storage may be unavailable. Report on explicit save. */}
  }
 }
 $: signature=JSON.stringify([storageKey,items.map(x=>[x.id,x.page])]);
 $: if(editing&&signature!==source)dialog.close();
 function start(){
  source=signature;
  editing=ordered(items,order).slice();
  notice='';
  error='';
  tick().then(()=>{if(dialog?.isConnected&&editing&&signature===source)dialog.showModal()});
 }
 function sections(rows,grouped){
  if(!grouped)return [{page:'',rows}];
  const byPage=new Map();
  for(const row of rows){
   if(!byPage.has(row.page))byPage.set(row.page,[]);
   byPage.get(row.page).push(row);
  }
  return [...byPage.keys()].sort().map(page=>({page,rows:byPage.get(page)}));
 }
 async function move(rows,i,j,event){
  const a=editing.indexOf(rows[i]),b=editing.indexOf(rows[j]);
  const container=event.currentTarget.closest('li');
  const direction=j-i;
  editing=editing.slice();
  [editing[a],editing[b]]=[editing[b],editing[a]];
  notice=rows[i].id+' · позиция '+(j+1)+' из '+rows.length;
  await tick();
  const buttons=container.querySelectorAll('button');
  const preferred=buttons[direction>0?1:0];
  (preferred.disabled?container.querySelector('button:enabled'):preferred)?.focus({preventScroll:true});
  container.scrollIntoView({block:'nearest'});
 }
 function apply(reset){
  if(!editing||signature!==source)return;
  const next=reset?[]:mergeOrder(order,editing.map(row=>row.id));
  if(storageKey){
   try{
    if(reset)localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey,JSON.stringify(next));
   }catch{error='Не удалось сохранить порядок в браузере.';return}
  }
  order=next;
  dialog.close();
 }
</script>
{#if order.length||ids.length>1}
 {#if !validOrder(ids)}<p role="status">Для изменения порядка нужны уникальные ID длиной до 128 символов.</p>{/if}
 {#if order.length}<p class="custom">Задан свой порядок. «Сбросить» вернёт порядок устройства.</p>{/if}
 <button type="button" class="arrange" disabled={!validOrder(ids)} on:click={start} aria-haspopup="dialog">Порядок элементов</button>
{/if}
<dialog bind:this={dialog} aria-label="Порядок элементов" on:close={()=>editing=null}>
 {#if editing}
  <div class="heading">
   <h2>Порядок элементов</h2>
   <p>{storageKey?'Сохранится в этом браузере для выбранного контроллера.':'Действует до закрытия сеанса.'} Конфигурация устройства не изменится.</p>
   <span role="status">{notice}</span>
  </div>
  <div class="list">
   {#each sections(editing,grouped) as section (section.page)}
    {#if section.page}<h3>{section.page}</h3>{/if}
    <ol>
     {#each section.rows as row,i (row.id)}
      <li>
       <span>{i+1}</span>
       <div><strong>{row.id}</strong><small>{row.label||''}{!grouped&&row.page?' · '+row.page:''}</small></div>
       <button type="button" aria-label={'Выше '+row.id} disabled={i===0} on:click={e=>move(section.rows,i,i-1,e)}>↑</button>
       <button type="button" aria-label={'Ниже '+row.id} disabled={i===section.rows.length-1} on:click={e=>move(section.rows,i,i+1,e)}>↓</button>
      </li>
     {/each}
    </ol>
   {/each}
  </div>
  {#if error}<p role="alert">{error}</p>{/if}
  <footer>
   <button type="button" on:click={()=>apply(true)}>Сбросить</button>
   <button type="button" on:click={()=>dialog.close()}>Отмена</button>
   <button type="button" class="save" on:click={()=>apply(false)}>Применить</button>
  </footer>
 {/if}
</dialog>
<style>
 dialog{padding:0;border:0;border-radius:12px;width:min(480px,96vw);max-width:96vw;color:#213b46;background:white;overflow-wrap:anywhere}
 dialog[open]{display:flex;flex-direction:column;max-height:90dvh}
 dialog::backdrop{background:#17263880}
 .heading,footer,.list{padding:10px 14px}
 .heading{background:#f1f7f7}
 h2,h3,p{margin:0;line-height:1.4}
 h2{font-size:18px}
 p,small,.heading span{font-size:13px;color:#536673}
 .heading span{display:block;min-height:1.35em;color:#116964}
 .list{overflow:auto;overscroll-behavior:contain}
 h3{font-size:15px;color:#116964}
 ol{padding:0;margin:0 0 10px}
 li,footer{display:flex;gap:6px;align-items:center}
 li{border-bottom:1px solid #dde5e8;padding:5px 0}
 li div{flex:1;min-width:0}
 li span{font-variant-numeric:tabular-nums;color:#60747e}
 small{display:block}
 button{height:auto;min-height:44px;padding:6px 10px;border:1px solid #aec4ca;border-radius:6px;background:white;color:#175e59;font-size:14px;cursor:pointer}
 button:disabled{opacity:.35;cursor:default}
 li button{width:44px;flex-shrink:0;font-size:22px}
 .custom{margin:4px 0}
 .arrange{margin:4px 0 10px}
 footer{flex-wrap:wrap;border-top:1px solid #dde5e8;justify-content:flex-end}
 footer button:first-child{margin-right:auto}
 .save{color:white;background:#116964}
 @media(max-width:390px){footer{padding:8px}footer button{padding:6px}}
</style>
