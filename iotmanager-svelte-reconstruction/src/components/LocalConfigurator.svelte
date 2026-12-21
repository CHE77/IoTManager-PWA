<script>
 import {viewChange} from '../lib/localViewHistory.js';
 import {onMount,onDestroy,tick,getContext} from 'svelte';
 import {displayTab,presentationOrder,orderedPages,orderKey,pageOrderKey,readPageOrder,readPresentation,displayRow} from '../lib/displayOrder.js';
 import DashboardMenu from './DashboardMenu.svelte';
 import DisplayOrder from './DisplayOrder.svelte';
 import LocalOrderDraft from './LocalOrderDraft.svelte';
 import LocalTabEdit from './LocalTabEdit.svelte';
 import LocalViewFile from './LocalViewFile.svelte';
 import PanelConfigCopy from './PanelConfigCopy.svelte';
 import LocalScenario from './LocalScenario.svelte';
 import Panel from './Panel.svelte';

 export let transport,layout,address;
 const changeView=getContext(viewChange);
 export let onBusy,selected='',menu=null,undoKey='';
 let visibility='all',tools,pageOrder=[];
 $: storageKey=snapshot?orderKey('esp',snapshot.root):'';
 async function choose(page){
  selected=page;
  await tick();
  tools?.focus({preventScroll:true});
  tools?.scrollIntoView({block:'start'});
 }
 function resetFilters(){
  selected='';
  query='';
  visibility='all';
 }
 let snapshot=null,login=false,busy=false,error='',active=true;
 let user='',password='',query='',order=[],draftOpen=false;
 let fields=new Map(),editingTab=false,members=null,fileOpen=false,copyOpen=false,scenarioOpen=false;
 function imported(){
  fileOpen=false;
  resetFilters();
  restoreView();
 }
 $: undoKey=members?'':storageKey;
 $: marked=members?rows.filter(row=>members.has(row.id)).length:0;
 function mark(group,checked){
  const next=new Set(members);
  for(const row of group){
   if(checked)next.add(row.id);
   else next.delete(row.id);
  }
  members=next;
 }
 function tabApplied(plan,name){
  if(members){
   resetFilters();
   members=null;
  }
  fields=plan.overrides;
  pageOrder=plan.pages;
  selected=name;
  editingTab=false;
  error='';
 }
 $: shown=(snapshot?.rows??[]).map(row=>displayRow(row,fields));
 export function restoreView(){
  const saved=readPresentation(storageKey);
  fields=saved.fields;
  order=saved.ids;
  pageOrder=readPageOrder(storageKey);
  error='';
 }
 function resetView(){
  if(!confirm('Вернуть названия, вкладки и порядок с ESP?'))return;
  try{
   changeView(storageKey,'Сброс вида',()=>{
    localStorage.removeItem(pageOrderKey(storageKey));
    localStorage.removeItem(storageKey);
   });
   pageOrder=[];
   fields=new Map();
   order=[];
   error='';
  }catch{error='Не удалось сбросить настройки браузера.'}
 }
 $: term=query.trim().toLowerCase();
 $: pages=orderedPages(shown.map(displayTab),pageOrder);
 $: if(snapshot&&selected&&!pages.includes(selected))selected='';
 $: rows=presentationOrder(shown,order).filter(row=>
  (!selected||displayTab(row)===selected)&&
  (visibility==='all'||Boolean(row.widget)===(visibility==='widget'))&&
  (!term||[row.id,row.label,row.subtype,row.page,row.widget].some(value=>value.toLowerCase().includes(term))));

 async function load(signIn=false){
  if(busy||!active)return;
  busy=true;
  onBusy(true);
  snapshot=null;
  error='';
  try{
   if(signIn){
    const attempt=transport.login(user,password);
    password='';
    await attempt;
    if(!active)return;
    user='';
    login=false;
   }
   const result=await transport.readElements(layout);
   if(!active)return;
   login=!result;
   fields=result?readPresentation(orderKey('esp',result.root)).fields:new Map();
   snapshot=result;
  }catch{
   if(active)error=login?'Вход не выполнен. Проверьте данные и подключение.':
    'Не удалось прочитать конфигурацию целиком. Подключитесь к ESP заново.';
  }finally{
   busy=false;
   if(active)onBusy(false);
  }
 }
 onMount(()=>{load()});
 onDestroy(()=>{active=false;user='';password='';snapshot=null});
</script>

<Panel title={snapshot?'':'Конфигуратор'}>
 <div class="local-config">
  {#if error}<p role="alert" class="error">{error}</p>{/if}
  {#if busy}
   <p role="status">{login?'Вход на контроллер…':'Чтение конфигурации…'}</p>
  {:else if login}
   <p>ESP <bdi>{address}</bdi> запрашивает данные входа в веб-интерфейс.</p>
   <p class="warning">Пароль и настройки передаются через WebSocket без шифрования. Проверьте адрес и используйте доверенную локальную сеть.</p>
   <form on:submit|preventDefault={()=>load(true)} autocomplete="off">
    <label>Логин ESP<input required bind:value={user} autocomplete="off" autocapitalize="none" spellcheck="false"/></label>
    <label>Пароль ESP<input required type="password" bind:value={password} autocomplete="off"/></label>
    <button class="primary" disabled={!user||!password||user.includes(':')}>Войти на ESP</button>
   </form>
   {#if user.includes(':')}<p role="alert">Логин не должен содержать двоеточие.</p>{/if}
  {:else if snapshot}
   {#if pages.length}<DashboardMenu bind:this={menu} bind:pageOrder {storageKey} {pages} {selected} onSelect={choose}/>{/if}
   <div class="tools summary" tabindex="-1" role="group" aria-label="Элементы контроллера" bind:this={tools}>
    <bdi>{snapshot.id}</bdi>
    <span role="status">Элементы · {rows.length} из {snapshot.rows.length}</span>
    <button disabled={!!members} aria-label="Обновить конфигурацию" on:click={()=>load()}>Обновить<span class="full">{' '}конфигурацию</span></button>
   </div>
   <div class="tools filters">
    <input type="search" aria-label="Поиск элементов" placeholder="ID, название, модуль, вкладка" bind:value={query}/>
    <select bind:value={visibility} aria-label="Наличие виджета">
     <option value="all">Все элементы</option>
     <option value="widget">С виджетом</option>
     <option value="hidden">Без виджета</option>
    </select>
    {#if selected}<span>Вкладка · <bdi>{selected}</bdi></span>{/if}
    {#if selected||term||visibility!=='all'}<button on:click={resetFilters}>Сбросить фильтры</button>{/if}
   </div>
   {#if members}
    <div class="tools selection">
     <span role="status">Выбрано · {members.size}{#if members.size>marked} · вне списка {members.size-marked}{/if}</span>
     <button disabled={!rows.length} on:click={()=>mark(rows,marked!==rows.length)}>{rows.length&&marked===rows.length?'Снять видимые':'Выбрать видимые'}</button>
     <button disabled={!members.size} on:click={()=>members=new Set()}>Снять все</button>
     <button on:click={()=>members=null}>Отменить выбор</button>
     <button class="primary" disabled={!members.size} aria-haspopup="dialog" on:click={()=>editingTab=true}>Перенести на вкладку</button>
    </div>
   {/if}
   <div class="tools actions" hidden={!!members}>
    {#if snapshot.rows.length}
     <button on:click={()=>members=new Set()}>Выбрать элементы</button>
     <button class="primary" aria-haspopup="dialog" on:click={()=>draftOpen=true}>Черновик панели</button>
     <button aria-haspopup="dialog" on:click={()=>fileOpen=true}>Файл вида панели</button>
     <button aria-haspopup="dialog" on:click={()=>copyOpen=true}>Копия JSON</button>
    {/if}
    <button aria-haspopup="dialog" on:click={()=>scenarioOpen=true}>Сценарий</button>
    {#if selected}<button aria-haspopup="dialog" on:click={()=>editingTab=true}>Переименовать вкладку</button>{/if}
    {#if fields.size||pageOrder.length||order.length}<button on:click={resetView}>Вернуть вид ESP</button>{/if}
    <DisplayOrder items={shown} {selected} bind:order {storageKey}/>
   </div>
   {#if members}
    <p class="hint">Выбор сохраняется при поиске и переключении вкладок. Перед переносом проверьте весь список.</p>
   {:else}
   <p class="hint">«Порядок» — вес на ESP. Изменения видны только в этом браузере.{#if selected||term||visibility!=='all'} {selected?'Черновик и сортировка охватывают выбранную вкладку целиком.':'Черновик и сортировка охватывают весь список.'}{/if}</p>
   {/if}
   {#if scenarioOpen}
    <LocalScenario rows={shown} controller={snapshot.id} onClose={()=>scenarioOpen=false}/>
   {/if}
   {#if copyOpen}
    <PanelConfigCopy {snapshot} {layout} {fields} {order} onClose={()=>copyOpen=false}/>
   {/if}
   {#if fileOpen}
    <LocalViewFile {snapshot} {layout} {storageKey} {order} {fields} {pageOrder} onClose={()=>fileOpen=false} onApply={imported}/>
   {/if}
   {#if editingTab}
    <LocalTabEdit {members} {pages} {selected} {snapshot} {layout} {storageKey} {order} {pageOrder} {fields} onClose={()=>editingTab=false} onApply={tabApplied}/>
   {/if}
   {#if draftOpen}
    <LocalOrderDraft {selected} {pageOrder} {snapshot} {layout} bind:fields bind:order onClose={()=>draftOpen=false}/>
   {/if}
   {#if rows.length}
    <div class="head" aria-hidden="true"><span>Элемент</span><span>Модуль</span><span>Вкладка</span><span>Виджет</span><span>Порядок</span></div>
    <ul>
     {#each rows as row (row.id)}
      <li class:marked={members?.has(row.id)}>
       {#if members}
        <label class="pick">
         <input type="checkbox" value={row.id} checked={members.has(row.id)} on:change={e=>mark([row],e.currentTarget.checked)}/>
         <span><strong>{row.label||row.id}</strong>{#if row.label}<small>{row.id}</small>{/if}</span>
        </label>
       {:else}
        <div><strong>{row.label||row.id}</strong>{#if row.label}<small>{row.id}</small>{/if}</div>
       {/if}
       <div data-title="Модуль">{row.subtype||'—'}</div>
       <div data-title="Вкладка">{row.page||'—'}</div>
       <div data-title="Виджет">{row.widget||'Без виджета'}{#if row.widget&&row.renderer&&row.renderer!==row.widget}<small>{row.renderer}</small>{/if}</div>
       <div data-title="Порядок">{row.order}</div>
      </li>
     {/each}
    </ul>
   {:else}
    <p>{snapshot.rows.length?'Нет совпадений.':'Элементы не настроены.'}</p>
   {/if}
  {/if}
 </div>
</Panel>
<style>
 .local-config{overflow-wrap:anywhere}
 form,.tools{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
 form{align-items:end}
 label{display:grid;gap:4px;min-width:0}
 .tools[hidden]{display:none}
 .selection{background:#eef6f6;border-radius:6px;padding:8px}
 .selection span{font-weight:600;color:#24535d;margin-right:auto}
 .marked{background:#ecf8f4}
 label.pick{display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer}
 .pick input{width:21px;height:21px;min-height:0;flex:none;margin:0;accent-color:#116964}
 .summary{scroll-margin-top:108px}
 .summary button{margin-left:auto}
 .filters{margin:8px 0}
 .filters span{min-width:0}
 input,select,button{max-width:100%;min-width:0;min-height:44px;height:auto;font-size:16px;white-space:normal}
 input[type=search]{flex:1 1 270px}
 .primary{background:#116964;color:white}
 .warning{padding:12px;color:#64420a;background:#fff4d9;border-radius:6px}
 ul{list-style:none;padding:0;margin:0}
 .head,li{display:grid;grid-template-columns:1.5fr 1fr 1fr 1fr 84px;gap:12px;padding:12px 8px}
 .head{background:#eef6f6;font-weight:600;color:#24535d;margin-top:10px;border-radius:6px}
 li+li{border-top:1px solid #dde5e8}
 small{display:block;margin-top:4px;color:#52666d}
 @media(max-width:700px){
  .head{display:none}
  li{display:block}
  div[data-title]{display:grid;grid-template-columns:6rem 1fr;margin-top:5px}
  div[data-title]::before{content:attr(data-title);color:#52666d}
  div[data-title] small{grid-column:2}
  .tools{gap:4px 8px}
  .actions:not([hidden]){display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
  .actions > :global(.custom){grid-column:1/-1}
  .actions > :global(button){width:100%;overflow-wrap:anywhere}
  .summary{font-size:14px}
  .summary .full{display:none}
  .tools button,.tools :global(.arrange){font-size:13px;flex:auto;min-height:44px;padding-inline:5px;margin-block:0}
  .summary button{flex:none}
  .hint{margin:8px 0 4px}
  .filters select{flex:1 1 130px}
  label,form button{width:100%}
 }
</style>
