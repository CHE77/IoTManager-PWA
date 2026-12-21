<script>
 import {onMount} from 'svelte';
 import {canRenameReference} from '../lib/scenarioDiagnostics.js';
 import {planScenarioCopy,scenarioTargets} from '../lib/scenarioCopy.js';

 export let report,rows,active,onClose,editPreview=null;
 const sources=report.entries.filter(group=>canRenameReference(group.id));
 const counts=new Map(sources.map(group=>[group.id,group.hits.length]));
 const targets=scenarioTargets(rows);
 let from=counts.has(active?.id)?active.id:sources[0]?.id;
 let dialog,body,preview=editPreview,error='',limit=30,replacements=new Map();
 onMount(()=>dialog.showModal());

 function choose(to,id=from){
  if(to)replacements.set(id,to);
  else replacements.delete(id);
  replacements=new Map(replacements);
  error='';
 }
 function compare(){
  try{
   preview=planScenarioCopy(report,rows,replacements);
   limit=30;
   dialog.scrollTop=body.scrollTop=0;
  }catch(e){error=e.message}
 }
 function download(){
  const link=document.createElement('a');
  const url=URL.createObjectURL(new Blob([preview.text],{type:'text/plain;charset=utf-8'}));
  link.href=url;
  link.download='scenario-edited.txt';
  try{link.click()}finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
 }
</script>

<dialog class="scenario-copy" aria-labelledby="copy-title" bind:this={dialog} on:close={onClose}>
 <h2 id="copy-title">{editPreview?'Сравнение с исходником':preview?'Проверка замен':'Замена ID в копии'}</h2>
 <div class="content" bind:this={body}>
  {#if preview}
   {#if editPreview}
    <p role="status">Изменено фрагментов · {preview.changes.length}</p>
    {#if report.counts.unknown}<p class="warning">ID вне ESP · {report.counts.unknown}. Проверьте сетевые привязки.</p>{/if}
   {:else}
    <p role="status">Заменено ссылок · {preview.count} · Изменено строк · {preview.changes.length}</p>
   {/if}
   {#if preview.merged?.length}
    <p class="warning">Ссылки на разные элементы объединятся. Проверьте ID <bdi>{preview.merged.join(', ')}</bdi>.</p>
   {/if}
   <p>Проверьте команды и аргументы. Скачивание сохранит отдельный файл. На ESP ничего не отправится.</p>
   {#each preview.changes.slice(0,limit) as change}
    <section>
     {#if editPreview}
      <strong>{change.before===null?'Добавлено':change.after===null?'Удалено':'Изменено'}</strong>
     {:else}
      <strong>Строка {change.line}</strong>
     {/if}
     {#if change.before!==null}
      <div class="before"><span>Было {change.beforeLine??''}</span><code>{change.before||'⏎'}</code></div>
     {/if}
     {#if change.after!==null}
      <div class="after"><span>Станет {change.afterLine??''}</span><code>{change.after||'⏎'}</code></div>
     {/if}
    </section>
   {/each}
   {#if preview.changes.length>limit}<button on:click={()=>limit+=30}>Показать ещё</button>{/if}
  {:else}
   <p>Выберите одну или несколько пар ID. Замены применятся одновременно ко всем упоминаниям в исходнике. Проверьте, нужны ли изменения сетевых ID.</p>
   <div class="fields">
    <label>Исходный ID
     <select bind:value={from}>
      {#each sources as group}
       <option value={group.id}>{group.id} · {group.hits.length}{group.kind==='unknown'?' · вне ESP':''}</option>
      {/each}
     </select>
    </label>
    <label>Новый ID на ESP
     <select value={replacements.get(from)??''} on:change={event=>choose(event.currentTarget.value)}>
      <option value="">Без замены</option>
      {#each targets as row}
       <option value={row.id} disabled={row.id===from}>{row.id}{row.label?' · '+row.label:''}{row.page?' · '+row.page:''}{row.widget?'':' · без виджета'}</option>
      {/each}
     </select>
    </label>
   </div>
   {#if !targets.some(row=>row.id!==from)}<p class="warning">На ESP нет подходящего ID для этой замены.</p>{/if}
   {#each [...replacements] as [id,to]}
    <div class="pair">
     <strong>{id} → {to} · {counts.get(id)}</strong>
     <button on:click={()=>choose('',id)}>Убрать</button>
    </div>
   {/each}
   {#if error}<p role="alert" class="warning">{error}</p>{/if}
  {/if}
 </div>
 <div class="actions">
  <button on:click={()=>dialog.close()}>{editPreview?'К редактированию':'Отмена'}</button>
  {#if preview}
   {#if !editPreview}<button on:click={()=>{preview=null;dialog.scrollTop=body.scrollTop=0}}>Назад</button>{/if}
   <button class="primary download" on:click={download}>Скачать scenario-edited.txt</button>
  {:else}
   <button class="primary" disabled={!replacements.size} on:click={compare}>Сравнить</button>
  {/if}
 </div>
</dialog>

<style>
 dialog{box-sizing:border-box;width:min(740px,96vw);max-width:96vw;max-height:94dvh;border:0;border-radius:12px;padding:0;color:#203846;overflow-wrap:anywhere}
 dialog[open]{display:flex;flex-direction:column}
 dialog::backdrop{background:#102b3c80}
 h2,.content,.actions{padding:12px 16px}
 h2{font-size:1.2rem;margin:0;border-bottom:1px solid #dbe6e8}
 .content{overflow:auto}
 p{margin:0 0 12px}
 .warning{color:#954410}
 .fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:12px}
 select,button{box-sizing:border-box;min-width:0;max-width:100%;margin:0;font-size:16px;border:1px solid #9db4ba;border-radius:6px;padding:7px 10px;background:white;color:#145856;min-height:42px}
 select{display:block;width:100%;margin-top:4px}
 .primary{background:#116964;color:white}
 button:disabled{opacity:.5}
 .actions,.pair{display:flex;flex-wrap:wrap;align-items:center;gap:8px;justify-content:space-between;border-top:1px solid #dbe6e8}
 .pair{padding:6px 0}
 section{margin-bottom:14px}
 .before,.after{padding:6px 8px;margin-top:3px;display:flex;gap:10px}
 .before{background:#fff0ea}
 .after{background:#e0f2ee}
 span{flex:0 0 82px;font-size:14px}
 code{white-space:pre-wrap;tab-size:4;font-size:15px;min-width:0}
 @media(max-width:540px){
  .fields{grid-template-columns:minmax(0,1fr)}
  .before,.after{display:block}
  code{display:block}
  .actions button{width:auto;flex:1}
  .actions .download{flex-basis:100%}
 }
 @media(max-height:480px){
  dialog[open]{display:block;overflow:auto}
  .content{overflow:visible}
 }
</style>
