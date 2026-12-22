<script>
 import {onMount,onDestroy,tick} from 'svelte';
 import {downloadScenario,filterReferences,inspectScenario,readLocalScenario} from '../lib/localScenario.js';
 import {planScenarioEdit,reviewScenario,renderDraft} from '../lib/scenarioEdit.js';

 import ScenarioCopy from './ScenarioCopy.svelte';
 import {canRenameReference} from '../lib/scenarioDiagnostics.js';

 export let rows,controller,onClose,connected,readScenario;
 let fromEsp=false,loadingEsp=false;
 let preview=null,checking=false,diagnostic=null;
 $: if(!connected){preview=null;diagnostic=null}
 let check=null,checkError='',reviewOpen=false;
 const messages={
  unchanged:'Исходник на ESP не изменился.',
  identical:'Файл на ESP уже совпадает с черновиком.',
  format:'На ESP изменились только BOM или переносы строк.',
  'draft-format':'Текст на ESP совпадает с черновиком. Отличаются BOM или переносы строк.',
  remote:'На ESP появилась новая версия сценария.',
  conflict:'Конфликт версий. На ESP и в черновике разные изменения.'
 };
 let dialog,picker,editor,report,active,position=0,location,request=0,reading=false,error='';
 let filter='all',query='',limit=40,copying=false;
 let editing=false,source,draft='',timer,pending=false,editPreview=null;
 $: changed=editing&&draft!==(source?.text??'');
 $: matches=report?filterReferences(report.entries,filter,query):[];
 onMount(()=>dialog.showModal());
 onDestroy(()=>{request++;clearTimeout(timer)});

 function warnBeforeUnload(event){
  if(!changed)return;
  event.preventDefault();
  event.returnValue=true;
 }

 function clearReview(){
  diagnostic=null;
  check=null;
  reviewOpen=false;
  checkError='';
 }
 function resetSelection(){
  clearReview();
  active=null;
  location=null;
  error='';
  query='';
  filter='all';
  limit=40;
 }

 async function startEditing(){
  source=report;
  draft=source?.text??'';
  if(!report)report=inspectScenario('',rows);
  error='';
  editing=true;
  await tick();
  editor?.focus();
 }
 function updateDraft(value){
  clearReview();
  draft=value;
  active=null;
  location=null;
  error='';
  pending=true;
  clearTimeout(timer);
  timer=setTimeout(()=>{
   try{report=inspectScenario(draft,rows)}
   catch(e){report=inspectScenario('',rows);error=e.message}
   pending=false;
  },180);
 }
 function finishEditing(close=false){
  if(changed&&!confirm('Закрыть черновик? Все изменения в этом окне будут потеряны.'))return;
  clearTimeout(timer);
  pending=false;
  editing=false;
  draft='';
  report=source;
  source=null;
  resetSelection();
  if(close)dialog.close();
 }
 function closeWindow(){
  if(editing)finishEditing(true);
  else dialog.close();
 }
 function compare(){
  try{
   editPreview=planScenarioEdit(source??{original:'',text:''},report);
  }catch(e){error=e.message}
 }

 export function hasContent(){
  return !!report||editing||loadingEsp;
 }
 async function openEsp(verify=false){
  if(reading||!connected||editing!==verify)return;
  if(verify&&(!fromEsp||pending||error))return;
  const token=++request;
  const reviewed=report;
  clearReview();
  reading=loadingEsp=true;
  error='';
  try{
   const {file,preview:checkDraft}=await readScenario();
   if(token!==request||!connected)return;
   let result;
   try{result=await readLocalScenario(file,rows)}
   catch{throw Error('ESP передал некорректный текст сценария. Проверьте кодировку UTF-8.')}
   if(token!==request||!connected)return;
   if(verify){
    if(!editing||pending||reviewed!==report){
     checkError='Черновик изменился во время чтения. Повторите сверку.';
     return;
    }
    const review=reviewScenario(source,report,result);
    check={...review,message:messages[review.state],time:new Date().toLocaleTimeString('ru-RU')};
    reviewOpen=true;
   }else{
    resetSelection();
    report=result;
    preview=checkDraft;
    fromEsp=true;
   }
  }catch(e){
   if(token!==request)return;
   if(verify)checkError='Сверка не выполнена. '+e.message;
   else error=e.message;
  }finally{
   if(token===request)reading=loadingEsp=false;
  }
 }
 async function previewOnEsp(){
  if(!connected||!preview||!editing||reading||pending||error)return;
  const token=++request,reviewed=report;
  const current=()=>token===request&&connected&&editing&&!pending&&reviewed===report;
  diagnostic=null;
  checking=reading=true;
  try{
   const {text}=renderDraft(source,draft);
   const size=new TextEncoder().encode(text).length;
   if(size>8192){
    diagnostic={message:'В черновике '+size+' байт с учётом переносов строк. Предел ESP — 8192 байта. Текст остался в браузере.'};
    return;
   }
   const result=await preview(text,current);
   if(!current())return;
   const {line}=result;
   const start=line?draft.split('\n').slice(0,line-1).join('\n').length+(line>1?1:0):0;
   diagnostic={...result,start,end:start+draft.slice(start).split('\n',1)[0].length};
  }catch{
   if(current())diagnostic={message:'Ответ ESP не получен. Проверьте подключение и повторите вход.'};
  }finally{
   if(token===request)checking=reading=false;
  }
 }
 async function openFile(){
  const file=picker.files[0];
  picker.value='';
  if(!file)return;
  const token=++request;
  copying=fromEsp=false;
  preview=null;
  report=null;
  resetSelection();
  reading=true;
  try{
   const result=await readLocalScenario(file,rows);
   if(token===request)report=result;
  }catch(e){if(token===request)error=e.message}
  finally{if(token===request)reading=false}
 }

 async function jump(hit,group=null,index=0){
  active=group;
  position=index;
  location=hit;
  await tick();
  if(!editor||location!==hit)return;
  editor.focus({preventScroll:true});
  editor.setSelectionRange(hit.start,hit.end);
  const style=getComputedStyle(editor);
  editor.scrollTop=(hit.line-1)*parseFloat(style.lineHeight)-editor.clientHeight/3;
  const lineStart=report.text.lastIndexOf('\n',hit.start-1)+1;
  const prefix=report.text.slice(lineStart,hit.start);
  const measure=document.createElement('canvas').getContext('2d');
  if(measure){
   measure.font=style.fontSize+' '+style.fontFamily;
   editor.scrollLeft=measure.measureText(prefix.replaceAll('\t','    ')).width-editor.clientWidth/3;
  }
  editor.scrollIntoView({block:'nearest'});
 }
 function step(delta){
  const index=(position+delta+active.hits.length)%active.hits.length;
  jump(active.hits[index],active,index);
 }
</script>

<svelte:window on:beforeunload={warnBeforeUnload}/>

<dialog class="local-scenario" aria-labelledby="scenario-title" bind:this={dialog} on:close={onClose} on:cancel|preventDefault={closeWindow}>
 <div class="heading">
  <h2 id="scenario-title">{editing?'Черновик сценария':'Сценарий'}</h2>
  <button on:click={closeWindow}>Закрыть</button>
 </div>
 <div class="body">
  <div class="intro">
   <span>ESP · <bdi>{controller}</bdi>{#if fromEsp} · Файл с ESP{:else if report&&(!editing||source)} · Локальный файл{/if}</span>
   {#if editing}
    <button class="discard" disabled={reading} on:click={()=>finishEditing()}>Отменить правки</button>
    {#if fromEsp&&connected}
     <button class="verify" disabled={reading||pending||!!error} on:click={()=>openEsp(true)}>Сверить с ESP</button>
    {/if}
    <button class="primary compare" disabled={reading||!changed||pending||!!error||!draft.trim()||report.issues.length>0||!report.complete} on:click={compare}>Сравнить</button>
   {:else}
    <input hidden type="file" accept=".txt,text/plain" bind:this={picker} on:change={openFile}/>
    {#if connected}
     <button class="primary esp-read" disabled={reading} on:click={()=>openEsp()}>{fromEsp?'Обновить с ESP':'Прочитать с ESP'}</button>
    {/if}
    {#if fromEsp}
     <button class="backup" disabled={reading} on:click={()=>downloadScenario(report.original,'scenario-esp.txt')}>Скачать исходник</button>
    {/if}
    <button disabled={reading} on:click={()=>picker.click()}>{report?'Сменить файл':'Открыть scenario.txt'}</button>
    <button class="edit" disabled={reading} on:click={startEditing}>{report?'Редактировать':'Создать сценарий'}</button>
    {#if report?.entries.some(group=>canRenameReference(group.id))}
     <button class="replace" disabled={reading||!report.complete||report.issues.length>0} on:click={()=>copying=true}>Заменить ID</button>
    {/if}
   {/if}
  </div>
  {#if !connected}<p class="warning" role="status">Связь с ESP потеряна. {#if report}Текст остался в этом окне. {/if}Список элементов получен до отключения.</p>{/if}
  {#if editing&&fromEsp&&connected&&preview}
   <div class="preview">
    <span>Текст черновика будет передан на ESP без шифрования. До 8192 байт, без записи и запуска.</span>
    <button class="check-esp" disabled={reading||pending||!!error||!draft.trim()} on:click={previewOnEsp}>Проверить на ESP</button>
   </div>
   {#if diagnostic}
    <div class="preview" class:warning={!diagnostic.ok} role="status">
     <span>ESP · {diagnostic.message}</span>
     {#if diagnostic.line}<button class="jump-error" on:click={()=>jump(diagnostic)}>Строка {diagnostic.line}</button>{/if}
    </div>
   {/if}
  {/if}
  {#if checking}<p role="status">ESP проверяет черновик…</p>
  {:else if reading}<p role="status">{loadingEsp?'Чтение scenario.txt с ESP…':'Проверка привязок…'}</p>
  {:else if !report}
   <p>{#if connected}Прочитайте scenario.txt с ESP или откройте свой файл.{:else}Откройте свой файл scenario.txt.{/if} Поддерживается UTF-8 до 512 КБ. Проверка охватывает все элементы контроллера, включая элементы без виджета.</p>
   <p>Создайте сценарий с нуля или отредактируйте копию файла. Исходник останется без изменений. Сценарий не запускается. Черновик удаляется при закрытии окна.</p>
  {/if}
  {#if editing&&fromEsp}
   {#if checkError}
    <p role="alert" class="warning">{checkError}</p>
   {:else if check}
    <div class="review" role="status">
     <span>Сверка · {check.time} · {check.message}</span>
     <button on:click={()=>reviewOpen=true}>Результат сверки</button>
    </div>
   {/if}
  {/if}
  {#if error}<p role="alert" class="warning">{error}</p>{/if}
  {#if report}
   <div class="summary" class:editing role="status">
    {#if pending}<span>Проверка…</span>
    {:else if !error}
     <span>Правил · {report.rules}</span><span>Ссылок · {report.references}</span>
     <span>На ESP · {report.counts.local}</span>
     {#if report.counts.unknown}<span class="missing">Вне ESP · {report.counts.unknown}</span>{/if}
     {#if report.counts.event}<span>Событий · {report.counts.event}</span>{/if}
     {#if editing&&!report.issues.length&&draft.trim()}<span>{preview?'Браузер · первичный разбор пройден':'Ошибок разбора нет'}</span>{/if}
    {/if}
   </div>
   {#if !pending&&!report.complete}<p class="warning" role="alert">Проверка остановлена. Показаны только разобранные ссылки.</p>{/if}
   {#if !pending&&report.issues.length}
    {#if !editing}<p class="warning">Замена ID доступна после устранения ошибок в файле.</p>{/if}
    <div class="issues">
     {#each report.issues as issue}
      <button on:click={()=>jump(issue)}>Строка {issue.line} · {issue.message}</button>
     {/each}
    </div>
   {/if}
   {#if !editing&&!report.text.trim()}
    <p>Файл сценария пуст.</p>
   {:else}
    <div class="workspace">
     <div class="source">
      <div class="nav">
       <span aria-live="polite">{#if location}Строка {location.line}{#if active} · <bdi>{active.id}</bdi> · {position+1} из {active.hits.length}{/if}{:else if editing}{changed?'Есть изменения':'Редактирование'}{:else}Только чтение{/if}</span>
       {#if active?.hits.length>1}
        <button aria-label="Предыдущая ссылка" on:click={()=>step(-1)}>↑</button>
        <button aria-label="Следующая ссылка" on:click={()=>step(1)}>↓</button>
       {/if}
      </div>
      <textarea readonly={!editing} wrap="off" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" aria-label="Текст сценария" placeholder="Введите сценарий" bind:this={editor} value={editing?draft:report.text} on:input={event=>updateDraft(event.currentTarget.value)}></textarea>
     </div>
     <div class="bindings">
      {#if report.entries.length}
       <div class="filters">
        <input type="search" aria-label="Поиск привязок" placeholder="ID, имя, вкладка" bind:value={query} on:input={()=>limit=40}/>
        <select aria-label="Тип привязки" bind:value={filter} on:change={()=>limit=40}>
         <option value="all">Все ID</option>
         <option value="unknown">Вне ESP</option>
         <option value="local">На ESP</option>
         <option value="event">События</option>
        </select>
       </div>
       <div class="list">
        {#each matches.slice(0,limit) as group (group.id)}
         <button class="binding" disabled={pending} class:unknown={group.kind==='unknown'} aria-pressed={active===group} on:click={()=>jump(group.hits[0],group)}>
          <strong><bdi>{group.id}</bdi> · {group.hits.length}</strong>
          <span>Строка {group.hits[0].line}</span>
          {#if group.kind==='local'}
           <small>{group.label||group.id} · {group.page} · {group.subtype}{#if group.hidden} · без виджета{/if}</small>
          {:else}
           <small>{group.kind==='event'?'Системное событие':'Нет на этом ESP · проверьте сетевой ID'}</small>
          {/if}
         </button>
        {:else}
         <p>Нет совпадений.</p>
        {/each}
        {#if matches.length>limit}<button on:click={()=>limit+=40}>Показать ещё</button>{/if}
       </div>
      {:else}<p>Ссылок на элементы не найдено.</p>{/if}
     </div>
    </div>
    <p class="note">{#if editing}Чтобы скачать копию, нажмите «Сравнить». {/if}Выберите ID для перехода к строке. {#if !preview}Команды, аргументы и сетевые ID требуют ручной проверки.{/if}</p>
   {/if}
  {/if}
 </div>
 {#if copying||editPreview||reviewOpen}
  <ScenarioCopy {report} {rows} {active} {editPreview} check={reviewOpen?check:null}
   onClose={()=>{copying=false;editPreview=null;reviewOpen=false}}/>
 {/if}
</dialog>

<style>
 dialog{box-sizing:border-box;width:min(1060px,96vw);max-width:96vw;max-height:94dvh;border:0;border-radius:12px;padding:0;color:#203846;overflow-wrap:anywhere}
 dialog[open]{display:flex;flex-direction:column}
 dialog::backdrop{background:#102b3c80}
 .heading,.intro,.summary,.nav,.filters,.review,.preview{display:flex;align-items:center;gap:6px 12px;justify-content:space-between;flex-wrap:wrap}
 .review,.preview{margin-top:8px;padding:6px 10px;background:#edf5f7;font-size:14px}
 .preview span{flex:1 1 240px}
 .heading,.body{padding:12px 16px}
 .heading{border-bottom:1px solid #dbe6e8}
 h2{font-size:1.2rem;margin:0}
 .body{overflow:auto}
 .summary{justify-content:flex-start;padding:8px 0;color:#22534c;font-size:14px}
 button,input,select,textarea{box-sizing:border-box;min-width:0;max-width:100%;margin:0;font-size:16px;border:1px solid #9db4ba;border-radius:6px;padding:7px 10px;background:white;color:#145856;min-height:42px}
 button.primary{background:#116964;color:white}
 button:disabled{opacity:.55}
 textarea:not([readonly]){background:white;border-color:#116964;min-height:clamp(190px,40dvh,510px);font-size:16px}
 input[hidden]{display:none}
 .workspace{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:14px}
 .source,.bindings{display:flex;flex-direction:column;min-width:0;gap:6px}
 .nav,.filters{min-height:42px;flex-wrap:nowrap;gap:6px}
 .nav span{margin-right:auto;font-size:14px}
 .nav button{min-width:42px}
 textarea{width:100%;flex:1;resize:none;color:#203846;background:#f5f9fa;font:15px/23px monospace;white-space:pre;tab-size:4}
 .filters input{flex:1}
 .list{height:clamp(210px,43dvh,530px);overflow:auto}
 .binding{width:100%;display:flex;align-items:baseline;flex-wrap:wrap;gap:3px 8px;justify-content:space-between;text-align:left;padding:9px;border-radius:0;border:none;border-bottom:1px solid #dbe6e8}
 .binding[aria-pressed=true]{background:#e0f2ee;box-shadow:inset 3px 0 #116964}
 .binding small{width:100%;color:#506775}
 .binding span,.note{font-size:14px;color:#506775}
 .issues{overflow:auto;max-height:140px;margin-bottom:8px}
 .issues button,.warning,.unknown,.missing{color:#864305}
 .issues button,.warning,.unknown{background:#fff6e8}
 .issues button{width:100%;text-align:left}
 .note{margin:10px 0 0}
 @media(max-width:740px){
  .workspace{grid-template-columns:minmax(0,1fr);gap:8px}
  .heading,.body{padding:8px 10px}
  .binding,.intro,.summary,.note,.nav span{font-size:13px}
  h2{font-size:1rem;flex:1;min-width:0}
  .intro button,.heading button{font-size:14px}
  .summary.editing{min-height:46px;align-content:center}
  textarea{flex:none;height:clamp(105px,23dvh,220px)}
  .list{height:clamp(135px,25dvh,250px)}
  .filters input,.filters select{padding-inline:5px}
 }
</style>
