<script>
 import {tick} from 'svelte';
 import ScenarioDiagnostics from './ScenarioDiagnostics.svelte';
 import {checkScenario} from '../lib/scenarioDiagnostics.js';
 import {planRepairs} from '../lib/referenceRepair.js';
 import ReferenceRepair from './ReferenceRepair.svelte';
 import Panel from './Panel.svelte';import ElementEditor from './ElementEditor.svelte';import {compareItems,catalogGroups,createItem,exportConfig,importConfig} from '../lib/config.js';
 import {newDraft,reviewDraft,previewDraft,labFrameLimit} from '../lib/configDraft.js';
 import DisplayOrder from './DisplayOrder.svelte';
 import {ordered} from '../lib/displayOrder.js';
 import DraftPreview from './DraftPreview.svelte';
 import DraftReview from './DraftReview.svelte';
 import {TEST_SCENARIO} from '../lib/scenarioTest.js';
 import {isTestTemplate,isTestBase} from '../lib/espConfigWrite.js';
 export let storageKey='';
 let order=[];
 export let model;export let physicalTest=false;export let readOnly=false;export let onSave;export let onReload;export let onOrder;export let busy=false;export let dirty=false;export let onDirty=()=>{};
 let counter=0;const rowKey=()=>globalThis.crypto?.randomUUID?.()||'row-'+(++counter);
 let choice='',importError='',rowKeys=[],lastModel,draft,review=null,reading=false;
 let invalid=new Set(),preview=null;
 let editor,diagnostics=null,originalIds=new Map();
 let repairs=null,undo=null,repairError='';
 $: renamed=draft?.config.some((row,i)=>originalIds.has(rowKeys[i])&&originalIds.get(rowKeys[i])!==row.id);
 function clearRepairs(){
  repairs=null;
  undo=null;
  repairError='';
 }
 function propose(){
  repairError='';
  try{repairs=planRepairs(draft,originalIds,rowKeys)}
  catch(e){repairError=e.message}
 }
 function applyRepairs(selected){
  if(!repairs||busy||reading||physicalTest||readOnly||review||invalid.size)return;
  const result=repairs.apply(draft,selected);
  const before={draft,originalIds,count:result.count};
  draft=result.draft;
  originalIds=result.ids;
  changed();
  undo=before;
  inspectScenario();
 }
 function undoRepairs(){
  draft=undo.draft;
  originalIds=undo.originalIds;
  changed();
  inspectScenario();
 }
 function trackRows(){
  rowKeys=draft.config.map(()=>rowKey());
  originalIds=new Map(rowKeys.map((key,i)=>[key,draft.config[i].id]));
 }
 function reset(source){
  clearRepairs();
  draft=newDraft(source);
  trackRows();
  diagnostics=null;
  invalid=new Set();
  review=null;
  preview=null;
  importError='';
 }
 function changed(){clearRepairs();review=null;preview=null;diagnostics=null;importError='';onDirty(true)}
 function inspectScenario(){
  diagnostics=checkScenario(draft,model.config,originalIds,rowKeys);
 }
 async function jump(issue){
  review=null;
  await tick();
  editor.focus({preventScroll:true});
  editor.setSelectionRange(issue.start,issue.end);
  if(editor.scrollHeight>editor.clientHeight){
   // Measure the prefix at the actual text width, including wrapped lines.
   const probe=editor.cloneNode(false);
   probe.style.cssText='position:fixed;visibility:hidden;height:0;min-height:0;border:0;overflow:hidden;width:'+editor.clientWidth+'px';
   probe.value=editor.value.slice(0,issue.end);
   editor.after(probe);
   editor.scrollTop=probe.scrollHeight-editor.clientHeight/2;
   probe.remove();
  }
  editor.scrollIntoView({block:'center'});
 }
 function showPreview(){
  try{
   importError='';
   preview=previewDraft(model,draft);
  }catch(e){importError=e.message}
 }
 function validity(key,ok){
  if(ok)invalid.delete(key);else invalid.add(key);
  invalid=new Set(invalid);
  if(!ok)changed();
 }
 function check(){
  try{
   importError='';
   review=reviewDraft(model,draft);
   inspectScenario();
  }catch(e){importError=e.message}
 }
 function discard(){
  if(!confirm('Отменить все правки черновика?'))return;
  reset(model);
  onDirty(false);
 }
 $: groups=catalogGroups(physicalTest?model.items.filter(x=>x.header||isTestTemplate(x)):model.items);
 $: if(model!==lastModel){lastModel=model;reset(model)}
 function displayList(config){
  const rows=config.map((item,index)=>({id:item.id,label:item.descr||item.subtype,page:item.page,index,order:item.order,descr:item.descr}));
  return config.some(item=>Object.hasOwn(item,'order'))?rows.sort(compareItems):rows;
 }
 $: displayItems=displayList(draft?.config??[]);
 $: displayRows=ordered(displayItems,order);
 function add(e){
  const template=model.items.find(x=>String(x.num)===e.currentTarget.value);
  if(template?.num&&(!physicalTest||(isTestTemplate(template)&&draft.config.length===3))){
   const item=createItem(template,draft.config),key=rowKey();
   draft.config=[...draft.config,item];
   rowKeys=[...rowKeys,key];
   if(![...originalIds.values()].includes(item.id))originalIds=new Map(originalIds).set(key,item.id);
   changed();
  }
  choice='';
 }
 function edit(i,item){draft.config=draft.config.map((x,j)=>j===i?item:x);changed()}
 function remove(i){if(physicalTest&&isTestBase(draft.config[i].id))return;draft.config=draft.config.filter((_,j)=>j!==i);validity(rowKeys[i],true);rowKeys=rowKeys.filter((_,j)=>j!==i);changed()}
 function download(){try{const a=document.createElement('a');const url=URL.createObjectURL(new Blob([exportConfig(draft.config,draft.scenario)],{type:'application/json'}));a.href=url;a.download='export.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){importError=e.message}}
 async function upload(e){
  const input=e.currentTarget,file=input.files[0],source=model;
  input.value='';
  if(!file||busy||review||reading)return;
  reading=true;
  try{
   if(file.size>labFrameLimit)throw Error('Файл импорта превышает 2 МиБ.');
   const data=importConfig(await file.text());
   if(source!==model||busy||!confirm('Заменить черновик данными из файла? Записи на устройство не будет.'))return;
   draft.config=data.config;draft.scenario=data.scenario;
   trackRows();invalid=new Set();changed();
  }catch(e){importError=e.message}
  finally{reading=false}
 }
</script>
<fieldset disabled={busy||reading||!!review} style="border:0;padding:0;margin:0;min-width:0">
<div class="config-grid">
<Panel title="Конфигуратор"><div class="toolbar"><select aria-label="Выберите элемент" bind:value={choice} on:change={add} disabled={busy||(physicalTest&&draft.config.length>=4)}><option value="">Выберите элемент</option>{#each groups as group}<optgroup label={group.label}>{#each group.items as item}<option value={String(item.num)}>{item.name}</option>{/each}</optgroup>{/each}</select><select disabled title="Портал пока не подключён"><option>Конфигурации портала</option></select></div>
<DisplayOrder items={displayItems} {storageKey} bind:order/>
<div class="table-scroll"><table class="config-table"><thead><tr><th>Тип</th><th>Id</th><th>Виджет</th><th>Вкладка</th><th>Название</th><th></th><th></th><th></th></tr></thead><tbody>
{#each displayRows as row (rowKeys[row.index])}
 {@const i=row.index}
 <ElementEditor editableOrder={!physicalTest&&!readOnly} item={draft.config[i]} widgets={model.widgets} {physicalTest} onChange={x=>edit(i,x)} onRemove={()=>remove(i)} onValid={ok=>validity(rowKeys[i],ok)} removable={!physicalTest||!isTestBase(row.id)} {onOrder}/>{/each}
</tbody></table></div></Panel>
<Panel title="Сценарии">
 <textarea bind:this={editor} class="scenario" class:bounded={!physicalTest&&!readOnly} aria-label="Сценарии" rows={draft.scenario.split('\n').length+1} bind:value={draft.scenario} readonly={physicalTest&&readOnly} on:input={changed} spellcheck="false"></textarea>
 {#if !physicalTest&&!readOnly&&!review}
  <div class="scenario-tools">
   <button type="button" disabled={busy||reading} on:click={inspectScenario}>Проверить сценарий</button>
   {#if renamed}
    <button type="button" aria-haspopup="dialog" disabled={busy||reading||invalid.size>0} on:click={propose}>Исправить ссылки</button>
   {/if}
   {#if undo}
    <span role="status">Заменено ссылок — {undo.count}</span>
    <button type="button" disabled={busy||reading} on:click={undoRepairs}>Отменить замены</button>
   {/if}
  </div>
  {#if repairError}<p role="alert" class="error">{repairError}</p>{/if}
  {#if diagnostics}<ScenarioDiagnostics result={diagnostics} onJump={jump} busy={busy||reading}/>{/if}
 {/if}
 {#if physicalTest}<p class="hint">Испытание: разрешён только сценарий vbtn34 → vout43 (123/45). Изменяйте его отдельно от элементов. Для удаления восстановите один пробел.</p><button disabled={readOnly||busy} on:click={()=>{draft.scenario=TEST_SCENARIO;changed()}}>Вставить тестовый сценарий</button> <button disabled={readOnly||busy} on:click={()=>{draft.scenario=' ';changed()}}>Удалить тестовый сценарий</button>{/if}</Panel>
</div></fieldset>
{#if review}
 <DraftReview source={model} {review} {busy} {diagnostics} onJump={jump} onCancel={()=>review=null} onApply={()=>onSave(review)}/>
{:else}
 <Panel>
  {#if !physicalTest&&!readOnly}
   <p class="hint" role="status">Web Lab · {model.settings.id} · ревизия {model.revision} · {dirty?'Черновик в памяти':'Нет изменений'}</p>
  {:else if dirty}<p class="hint">Есть несохранённые изменения.</p>{/if}
  {#if invalid.size}<p role="alert" class="error">Исправьте значения модификаторов. Строк с ошибками — {invalid.size}.</p>{/if}
  {#if importError}<p role="alert" class="error">{importError}</p>{/if}
  <div class="actions">
   {#if physicalTest||readOnly}
    <button disabled={busy||readOnly||reading} on:click={()=>onSave(draft)}>{busy?'Сохранение…':'Подготовить запись'}</button>
   {:else}
    <button disabled={busy||reading||invalid.size>0} aria-haspopup="dialog" on:click={showPreview}>Предпросмотр панели</button>
    <button class="check" disabled={busy||reading||!dirty||invalid.size>0} on:click={check}>Проверить изменения</button>
    <button disabled={busy||reading||!dirty} on:click={discard}>Отменить правки</button>
   {/if}
   <button disabled={busy||reading} on:click={onReload}>Перечитать конфигурацию</button>
   <button disabled={reading||invalid.size>0} on:click={download}>Экспорт конфигурации</button>
   <label class="file-button">Импорт конфигурации<input type="file" accept=".json,application/json,text/plain" disabled={busy||reading} on:change={upload}></label>
  </div>
 </Panel>
{/if}
{#if preview&&!physicalTest&&!readOnly}
 <DraftPreview {preview} {order} onClose={()=>preview=null}/>
{/if}
{#if repairs&&!physicalTest&&!readOnly}
 <ReferenceRepair plan={repairs} {busy} onApply={applyRepairs} onClose={()=>repairs=null}/>
{/if}
<style>
 .scenario-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px}
 .scenario-tools button{min-height:44px}
 .scenario.bounded{max-height:55vh}
 .actions button,.actions .file-button{height:auto;min-height:44px}
 .actions button.check{background:#116964;color:white;border-color:#116964}
 .actions button:disabled{opacity:.55}
 @media(max-width:639px){
  .config-table,.config-table tbody{display:block;width:100%;min-width:0}
  .config-table thead{display:none}
  .toolbar select{height:44px}
 }
 @media(min-width:640px) and (max-width:1250px){
  .config-grid{grid-template-columns:minmax(0,1fr)}
 }
</style>
