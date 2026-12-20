<script>
 import {onDestroy} from 'svelte';
 import DisplayOrder from '../src/components/DisplayOrder.svelte';
 import Widget from '../src/components/Widget.svelte';
 import {ordered} from '../src/lib/displayOrder.js';
 export let transport;
 let order=[],preview=false;
 let snapshot=null,busy=false,active=true,error=false,selection=-1;
 onDestroy(()=>{active=false;snapshot=null});
 async function read(){
  if(!active||busy)return;
  busy=true;
  error=false;
  snapshot=null;
  selection=-1;
  try{
   const result=await transport.ready && await transport.read();
   if(!active||performance.now()>=transport.expiresAt)return;
   if(result)snapshot=result;
   else error=true;
  }catch{error=true}
  finally{busy=false}
 }
 function group(rows){
  const tabs=new Map(),hidden=[];
  for(const row of rows){
   if(!row.view){hidden.push(row);continue}
   const tab=row.view.tab;
   if(!tabs.has(tab))tabs.set(tab,[]);
   tabs.get(tab).push(row);
  }
  const groups=Array.from(tabs,([tab,entries])=>({title:tab?'Вкладка «'+tab+'»':'Без вкладки',entries}));
  if(hidden.length)groups.push({title:'Без виджета',entries:hidden});
  return groups;
 }
 $: groups=group(snapshot?.rows??[]).map(g=>({...g,entries:ordered(g.entries,order)}));
 $: items=groups.flatMap(g=>g.entries.map(row=>({id:row.id,label:row.subtype,page:g.title})));
</script>

<section class="panel bindings" aria-label="Привязки элементов">
 <div class="tools">
  <button disabled={busy} on:click={read}>{busy?'Чтение…':snapshot?'Обновить привязки':'Получить привязки'}</button>
  {#if groups.length>1}
   <select aria-label="Фильтр по вкладке" bind:value={selection}>
    <option value={-1}>Все элементы</option>
    {#each groups as g,i}<option value={i}>{g.title}</option>{/each}
   </select>
  {/if}
 </div>
 {#if error}
  <p role="alert">Не удалось проверить все привязки. Проверьте доступ и повторите чтение.</p>
 {:else if snapshot}
  <p role="status">Поколение {snapshot.generation} · Элементов — {snapshot.rows.length} · Виджетов — {snapshot.widgetCount}</p>
  <div class="tools">
   <button on:click={()=>preview=!preview}>{preview?'Список привязок':'Предпросмотр панели'}</button>
   <DisplayOrder {items} bind:order grouped/>
  </div>
  {#if preview}<p class="hint">Макет без показаний. Управление отключено.</p>{/if}
  {#each groups as g,i}
   {#if selection===-1||selection===i}
    <h2>{g.title}</h2>
    {#each g.entries as row (row.id)}
     {#if preview&&row.view}
      <div class="preview" data-item={row.id}>
       <Widget w={{topic:row.id,descr:row.id,name:row.view.name,widget:row.view.widget}} disabled/>
       {#if row.view.date}
        <Widget w={{topic:row.id+'-date',descr:'Дата графика',widget:'input',type:'date'}} disabled/>
       {/if}
      </div>
     {:else}
     <div class="binding">
      <div><strong>{row.id}</strong><small>{row.subtype}</small></div>
      {#if row.view}
       <div><code>{row.view.name}</code><small>{row.view.widget}</small>
        {#if row.view.date}<small>Дата графика · {row.id}-date</small>{/if}
       </div>
      {/if}
     </div>
     {/if}
    {/each}
   {/if}
  {:else}
   <p>Элементы не настроены.</p>
  {/each}
 {:else if busy}
  <p role="status">Сверяем элементы и раскладку…</p>
 {:else}
  <p>Только просмотр ID, типов модулей, виджетов и вкладок.</p>
 {/if}
</section>
<style>
 .bindings{color:#263b47;padding:16px;overflow-wrap:anywhere}
 .tools,.binding{display:flex;align-items:center;justify-content:space-between;gap:10px}
 .tools{flex-wrap:wrap}
 button,select{min-height:44px;padding:10px;font-size:15px;border:1px solid #aec4ca;border-radius:6px;max-width:100%;min-width:0}
 button{background:#116964;color:white;border-color:#116964;cursor:pointer;font-weight:600}
 button:disabled{opacity:.6}
 select{background:white;color:inherit}
 p{line-height:1.5;font-size:14px;color:#536673}
 h2{font-size:16px;color:#175e59;background:#edf7f5;border-radius:6px;padding:10px;margin:16px 0 0}
 .preview{padding:12px 8px;border-bottom:1px solid #dde5e8}
 .preview :global(:disabled){pointer-events:none;min-width:0;max-width:100%}
 .binding{padding:12px 8px;border-bottom:1px solid #dde5e8}
 .binding div{min-width:0}
 .binding div+div{text-align:right}
 small{display:block;color:#536673;margin-top:4px}
 code{color:#116964;font-weight:bold}
 @media(max-width:480px){button,select{width:100%}}
</style>
