<script>
 import {onDestroy,onMount} from 'svelte';
 import {readPanelFile,reviewCopy} from '../lib/panelConfigCopy.js';

 import {readLayoutFile,planLayoutCopy} from '../lib/panelLayoutCopy.js';
 import DraftPreview from './DraftPreview.svelte';

 export let snapshot,layout,fields,order,onClose;
 const labels={order:'Порядок',descr:'Название',page:'Вкладка'};
 let dialog,picker,summary,source,chosen,edits=new Map(),numbered=false,reading=false,error='',request=0;
 let layoutPicker,layoutFile,layoutError='',layoutReading=false,preview;
 $: plan=layoutFile&&source&&!source.catalog&&review?.changes?inspectLayout(layoutFile,source,review.changes):null;
 function inspectLayout(file,config,changes){
  try{return planLayoutCopy(file,config,changes,snapshot)}
  catch(e){return {issue:e.message}}
 }
 async function loadLayout(){
  const file=layoutPicker.files[0];
  if(!file)return;
  layoutPicker.value='';
  const token=++request;
  layoutFile=null;
  layoutReading=true;
  layoutError='';
  try{
   const result=await readLayoutFile(file,snapshot,layout);
   if(token===request)layoutFile=result;
  }catch(e){if(token===request)layoutError=e.message}
  finally{if(token===request)layoutReading=false}
 }
 $: patch=edits.get(chosen?.index)??{};
 $: compatible=chosen?snapshot.rows.filter(row=>row.subtype===chosen.subtype&&row.widget===chosen.widget):[];
 $: review=inspect(source,edits,numbered);
 function inspect(file,values,renumber){
  if(!file)return null;
  try{return {changes:reviewCopy(file,values,renumber)}}
  catch(e){return {issue:e.message}}
 }
 onMount(()=>dialog.showModal());
 onDestroy(()=>{request++});
 async function load(){
  const file=picker.files[0];
  if(!file)return;
  picker.value='';
  const token=++request;
  source=null;
  layoutFile=null;
  preview=null;
  layoutError='';
  layoutReading=false;
  chosen=null;
  edits=new Map();
  reading=true;
  error='';
  try{
   const result=await readPanelFile(file,snapshot,fields,order);
   if(token!==request)return;
   source=result;
   chosen=result.catalog?result.items[0]:null;
   numbered=result.renumber;
  }catch(e){if(token===request)error=e.message}
  finally{if(token===request)reading=false}
 }
 function edit(values){
  edits=new Map(edits).set(chosen.index,values);
 }
 function useItem(event){
  const select=event.currentTarget;
  const row=compatible[select.selectedIndex-1];
  if(row)edit(source.targets.get(row.id));
  select.selectedIndex=0;
 }
 function downloadLayout(){
  if(!plan?.render)return;
  saveFile('layout-edited.json',plan.render);
 }
 function download(){
  if(!review?.changes?.length)return;
  saveFile(source.catalog?'items-edited.json':'config-edited.json',()=>source.render(review.changes));
 }
 function saveFile(name,render){
  try{
   const text=render();
   const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
   const link=document.createElement('a');
   link.href=url;
   link.download=name;
   try{link.click()}finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
  }catch{error='Не удалось создать копию файла.'}
 }
 function format(value){
  return value===undefined?'нет поля':value===''?'пусто':value;
 }
</script>

<dialog class="config-copy" bind:this={dialog} aria-labelledby="copy-title" on:close={onClose}>
 <div class="title">
  <h2 id="copy-title">Копия JSON</h2>
  <button on:click={()=>dialog.close()}>Закрыть</button>
 </div>
 <div class="body">
  {#if !source}
   <p><b>config.json</b> · Перенести локальные названия, вкладки и порядок элементов контроллера <bdi>{snapshot.id}</bdi> в копию его файла.</p>
   <p>Затем можно выбрать <b>layout.json</b> для согласованной копии панели.</p>
   <p><b>items.json</b> · Изменить шаблоны для новых элементов.</p>
   <p>Выберите исходный JSON до 2 МБ. Файл останется в браузере. Исходник и настройки ESP не изменятся.</p>
  {/if}
  <input hidden type="file" accept="application/json,.json" bind:this={picker} on:change={load}/>
  <button on:click={()=>picker.click()} disabled={reading}>{source?'Выбрать другой файл':'Выбрать JSON'}</button>
  {#if reading}<p role="status">Проверка файла…</p>{/if}
  {#if source?.catalog}
   <h3>Шаблоны items.json · {source.items.length}</h3>
   <label>Шаблон
    <select bind:value={chosen}>
     {#each source.items as item}<option value={item}>{item.title} · {item.id}</option>{/each}
    </select>
   </label>
   {#if compatible.length}
    <label>Взять значения из элемента
     <select on:change={useItem}>
      <option value="">Выберите элемент</option>
      {#each compatible as row}<option value={row.id}>{row.id} · {source.targets.get(row.id).descr}</option>{/each}
     </select>
    </label>
   {/if}
   <div class="fields">
    {#each ['descr','page','order'] as key}
     <label>{labels[key]}
      <input value={patch[key]??chosen[key]??''} placeholder={key==='order'?'Нет поля':''}
       on:input={event=>edit({...patch,[key]:event.currentTarget.value})}/>
     </label>
    {/each}
   </div>
   <p>Меньший вес идёт первым. При переносе из элемента вес равен его позиции в общем списке.</p>
   {#if edits.has(chosen.index)}<button on:click={()=>{edits=new Map(edits);edits.delete(chosen.index)}}>Сбросить шаблон</button>{/if}
  {:else if source}
   <h3>Элементы config.json · {source.items.length}</h3>
   <label class="number"><input type="checkbox" bind:checked={numbered}/>Задать order от 1 до {source.items.length} по текущему виду</label>
   <p>Учитываются все элементы, включая скрытые фильтрами. Порядок самих вкладок остаётся в браузере.</p>
   <section class="layout-copy" aria-label="Раскладка панели">
    <input hidden type="file" accept="application/json,.json" bind:this={layoutPicker} on:change={loadLayout}/>
    <button disabled={layoutReading} on:click={()=>layoutPicker.click()}>{layoutFile?'Заменить layout.json':'Выбрать layout.json'}</button>
    {#if layoutReading}<p role="status">Проверка раскладки…</p>{/if}
    {#if layoutError||plan?.issue}
     <p role="alert">{layoutError||plan.issue}</p>
    {:else if plan}
     <p role="status">Виджетов · {plan.preview.draft.count} · изменено {plan.summary.length}</p>
     <button on:click={()=>preview=plan.preview} aria-haspopup="dialog">Предпросмотр панели</button>
     {#if plan.summary.length}
      <button class="save-layout" on:click={downloadLayout}>Скачать layout-edited.json</button>
      <details>
       <summary>Позиции и веса виджетов</summary>
       <p>Индекс order начинается с нуля. Вес w задаёт порядок сортировки. После смены нумерации скачайте обе копии заново.</p>
       <ol>
        {#each plan.summary as item}
         <li><bdi>{item.id}</bdi> · order {item.from} → {item.to} · w {item.weight}</li>
        {/each}
       </ol>
      </details>
     {:else}
      <p>Исходная раскладка уже подходит.</p>
     {/if}
    {/if}
   </section>
  {/if}
  {#if review?.changes}
   {#if review.changes.length}
    <h3 bind:this={summary} tabindex="-1">Что изменится</h3>
    <ol>
     {#each review.changes as change}
      <li><bdi>{change.title}</bdi> · {labels[change.field]}<br/>
       <span>{format(change.before)}</span> → <strong>{format(change.after)}</strong>
      </li>
     {/each}
    </ol>
   {:else}<p role="status">{source.catalog?'Нет изменений для скачивания.':'В config.json нет изменений.'}</p>{/if}
  {/if}
  {#if error||review?.issue}<p role="alert">{error||review.issue}</p>{/if}
 </div>
 {#if source}
  <div class="footer">
   <div>
    {#if review?.changes?.length}
     <button class="jump" on:click={()=>{summary.focus();summary.scrollIntoView({block:'start'})}}>Изменений · {review.changes.length}</button>
    {/if}
    <small>Копия содержит все данные исходника. Храните её в надёжном месте.</small>
   </div>
   <button disabled={!review?.changes?.length} on:click={download}>Скачать {source.catalog?'items-edited.json':'config-edited.json'}</button>
  </div>
 {/if}
 {#if preview}<DraftPreview {preview} onClose={()=>preview=null}/>{/if}
</dialog>

<style>
 dialog{box-sizing:border-box;width:min(660px,96vw);max-width:96vw;max-height:94dvh;padding:0;border:none;border-radius:12px;color:#203846;overflow-wrap:anywhere}
 dialog[open]{display:flex;flex-direction:column}
 dialog::backdrop{background:#102b3c80}
 .body,.title,.footer{padding:12px 16px}
 .title,.footer{display:flex;align-items:center;gap:8px;justify-content:space-between;border-bottom:1px solid #dbe6e8}
 .body{overflow:auto}
 .layout-copy{border-block:1px solid #dbe6e8;padding:10px 0;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
 .layout-copy p,.layout-copy details{flex-basis:100%;margin:0}
 .layout-copy summary{padding:8px 0;color:#145856;cursor:pointer}
 button.save-layout{background:#116964;color:white}
 .footer{border-top:1px solid #dbe6e8}
 .footer > button{background:#116964;color:white;flex:none}
 button.jump{font-size:14px;display:block;padding:0 0 5px;min-height:30px;border:none;text-decoration:underline}
 h2,h3,p{margin:0 0 10px}
 h2{font-size:1.15rem;margin:0}
 h3{font-size:1rem;margin-top:12px}
 button,select,input{box-sizing:border-box;min-width:0;max-width:100%;font-size:16px;border:1px solid #9db4ba;background:white;color:#145856;border-radius:6px;padding:7px 9px;min-height:42px;margin:0}
 button:disabled{opacity:.55}
 label{display:grid;gap:3px;margin-bottom:8px;min-width:0}
 label.number{display:flex;align-items:center;gap:8px}
 input[type=checkbox]{min-height:0;width:20px;height:20px;flex:none;accent-color:#116964}
 .fields{display:grid;grid-template-columns:2fr 2fr 1fr;gap:8px}
 ol{padding:0;margin:0;list-style:none}
 li{padding:7px 0;border-top:1px solid #dbe6e8}
 strong{color:#116964}
 [role=alert]{color:#a32c26}
 @media(max-width:520px){
  .body,.title,.footer{padding:10px;font-size:14px}
  .fields{grid-template-columns:2fr 1fr;gap:0 8px}
  .fields label:first-child{grid-column:1/-1}
  .footer{flex-direction:column}
  .footer button{width:100%}
 }
 @media(max-height:420px){dialog[open]{display:block}}
</style>
