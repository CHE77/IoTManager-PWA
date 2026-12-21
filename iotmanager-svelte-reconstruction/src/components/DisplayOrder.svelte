<script>
 import {tick,getContext} from 'svelte';
 import {viewChange} from '../lib/localViewHistory.js';
 const changeView=getContext(viewChange)??((key,label,write)=>write());
 import {displayTab,orderedPages,presentationOrder,tabOrder,validOrder,mergeOrder,readPageOrder,savePageOrder,saveDisplayOrder,readPresentation} from '../lib/displayOrder.js';
 export let items,order=[],storageKey='',grouped=false,selected='';
 export let tabs=false,pageOrder=[];
 $: title=tabs?'Порядок вкладок':'Порядок элементов';
 let initial=[],comparing=false,list;
 let loaded='',dialog,editing=null,error='',notice='',source='';
 $: ids=items.map(item=>item.id);
 $: sortable=selected?items.filter(row=>displayTab(row)===selected).length>1:order.length>0||ids.length>1;
 $: if(loaded!==storageKey){
  loaded=storageKey;
  order=tabs?readPageOrder(storageKey):readPresentation(storageKey).ids;
  error='';
 }
 $: signature=JSON.stringify([storageKey,selected,pageOrder,items.map(x=>[x.id,x.page])]);
 $: if(editing&&signature!==source)dialog.close();
 function start(){
  source=signature;
  const rows=presentationOrder(items,order);
  editing=selected?rows.filter(row=>displayTab(row)===selected):rows.slice();
  initial=sections(editing,grouped);
  comparing=false;
  notice='';
  error='';
  tick().then(()=>{if(dialog?.isConnected&&editing&&signature===source)dialog.showModal()});
 }
 function sections(rows,grouped){
  if(!grouped||selected)return [{page:'',rows}];
  const byPage=new Map();
  for(const row of rows){
   if(!byPage.has(row.page))byPage.set(row.page,[]);
   byPage.get(row.page).push(row);
  }
  return orderedPages(byPage.keys(),pageOrder).map(page=>({page,rows:byPage.get(page)}));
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
 function compare(){
  comparing=!comparing;
  list.scrollTop=0;
 }
 function apply(reset){
  if(!editing||signature!==source)return;
  const moved=editing.map(row=>row.id);
  try{
   const next=selected?tabOrder(items,order,selected,reset?null:moved)
    :reset?[]:mergeOrder(order,moved);
   if(storageKey)changeView(storageKey,title,()=>{
    if(tabs)savePageOrder(storageKey,next);
    else saveDisplayOrder(storageKey,next);
   });
   order=next;
  }catch{error='Не удалось сохранить порядок в браузере.';return}
  dialog.close();
 }
</script>
{#if sortable}
 {#if !validOrder(ids)}<p role="status">{tabs?'Допустимо до 1024 вкладок с названиями длиной до 128 символов.':'Для изменения порядка нужны уникальные ID длиной до 128 символов.'}</p>{/if}
 {#if !tabs&&order.length}<p class="custom">{selected?'«Сбросить» вернёт исходный порядок только на этой вкладке.':'Задан свой порядок. «Сбросить» отменит ручную сортировку.'}</p>{/if}
 <button type="button" class:arrange={!tabs} class:tab-order={tabs} disabled={!validOrder(ids)} on:click={start} aria-haspopup="dialog">{title}</button>
{/if}
<dialog bind:this={dialog} aria-label={title} on:close={event=>{if(!event.currentTarget.open)editing=null}}>
 {#if editing}
  <div class="heading">
   <div class="title">
    <h2>{title}</h2>
    <button type="button" aria-pressed={comparing} on:click={compare}>{comparing?'Изменить':'Сравнить'}</button>
   </div>
   {#if tabs}<p class="scope">«Все вкладки» всегда в начале. «Сбросить» вернёт порядок по названию.</p>{/if}
   {#if selected}<p class="scope">Вкладка «<bdi>{selected}</bdi>» · {editing.length}</p>{/if}
   <p>{storageKey?'Сохранится в этом браузере для выбранного контроллера.':'Действует до закрытия сеанса.'} Конфигурация устройства не изменится.</p>
   <span role="status">{notice}</span>
  </div>
  <div class="list" bind:this={list}>
   {#each sections(editing,grouped) as section,index (section.page)}
    {#if section.page}<h3>{section.page}</h3>{/if}
    {#if comparing}
     <table aria-label={section.page||selected||'Сравнение порядка'}>
      <thead><tr><th>№</th><th>Было</th><th>Станет</th></tr></thead>
      <tbody>
       {#each section.rows as row,i (row.id)}
        {@const previous=initial[index].rows[i]}
        <tr class:changed={previous.id!==row.id}>
         <th scope="row">{i+1}</th>
         {#each [previous,row] as item}
          <td><bdi>{item.label||item.id}</bdi>{#if item.label&&item.label!==item.id}<small>{item.id}</small>{/if}</td>
         {/each}
        </tr>
       {/each}
      </tbody>
     </table>
    {:else}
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
    {/if}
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
 .title{display:flex;align-items:center;justify-content:space-between;gap:4px}
 .title button{padding:4px 7px;flex-shrink:0}
 .scope{font-weight:600;color:#116964}
 table{width:100%;table-layout:fixed;border-collapse:collapse}
 th,td{padding:7px 5px;text-align:left;white-space:normal;overflow-wrap:anywhere;border-bottom:1px solid #dde5e8}
 th:first-child{width:3em}
 .changed td:last-child{background:#e4f5ef;color:#115b51;font-weight:bold}
 h2,h3,p{margin:0;line-height:1.4}
 h2{font-size:18px}
 p,small,.heading span{font-size:13px;color:#536673}
 .heading span{display:block;min-height:1.35em;color:#116964}
 .list{min-height:0;overflow:auto;overscroll-behavior:contain}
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
 @media(max-width:390px){.title h2{font-size:15px;text-align:left}footer{padding:8px}footer button{padding:6px}}
</style>
