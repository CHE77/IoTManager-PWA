<script>
 import {onMount} from 'svelte';
 import ScenarioDiagnostics from './ScenarioDiagnostics.svelte';
 export let diagnostics;
 export let onJump;
 import {makeBackup} from '../lib/diagnostics.js';
 export let source;
 export let review;
 export let busy;
 export let onApply;
 export let onCancel;
 let downloaded=false;
 let panel;
 onMount(()=>panel.focus());
 function backup(){
  const data=makeBackup(source,source.layout);
  const a=document.createElement('a');
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  a.href=url;
  a.download='iotmanager-backup-r'+source.revision+'.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  downloaded=true;
 }
</script>

<section class="panel review" aria-label="Проверка черновика" bind:this={panel} tabindex="-1">
 <div class="top">
  <h2>Перед записью в Web Lab</h2>
  <span><bdi>{source.settings.id}</bdi> · ревизия {review.revision}</span>
 </div>
 <div class="stats">
  <div>Элементы <strong>{review.config.length}</strong></div>
  <div>Виджеты <strong>{review.layout.length}</strong></div>
  <div>Запрос <strong>{review.length.toLocaleString('ru-RU')} Б</strong></div>
 </div>
 <div class="changes">
  {#each review.changes as row (row.id)}
   <article>
    <h3><bdi>{row.id}</bdi> <small class:removed={row.action==='Удалён'}>{row.action}</small></h3>
    {#each row.fields as field}
     <div class="field">
      <span>{field.label}</span>
      <bdi>{field.before??'—'}</bdi><span aria-hidden="true">→</span><bdi>{field.after??'—'}</bdi>
     </div>
    {/each}
    {#if row.modifiers}<p>Дополнительных параметров с изменениями — {row.modifiers}. Значения скрыты.</p>{/if}
   </article>
  {/each}
 </div>
 {#if review.reordered}<p>Изменился порядок элементов конфигурации.</p>{/if}
 {#if !review.widgets.equal}
  <p>Раскладка · добавлено {review.widgets.missing}, удалено {review.widgets.extra}, изменено {review.widgets.changed}, перемещено {review.widgets.moved}.</p>
 {/if}
 {#if review.scenarioChanged}
  <p>Сценарий изменён · {review.oldSize} → {review.newSize} байт. Текст доступен выше.</p>
 {/if}
 {#if review.scenario.trim()&&diagnostics}
  <ScenarioDiagnostics result={diagnostics} {onJump} {busy}/>
 {/if}
 <p class="hint">Копия содержит исходные файлы конфигурации, включая параметры модулей и сценарий. Храните её локально.</p>
 <div class="buttons">
  <button disabled={busy} on:click={onCancel}>Вернуться к правкам</button>
  <button disabled={busy} on:click={backup}>{downloaded?'Скачать копию ещё раз':'Скачать исходную копию'}</button>
  <button class="apply" disabled={busy} on:click={onApply}>{busy?'Ожидание…':'Подтвердить запись'}</button>
 </div>
</section>
<style>
 .review{padding:16px;margin-top:14px;color:#263b47;overflow-wrap:anywhere;scroll-margin-top:70px}
 .review:focus{outline:2px solid #89bfb9}
 .top,.buttons,.stats{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
 .top{justify-content:space-between}
 h2{font-size:17px;padding:0;border:none;margin:0}
 .top span,.field span,p{color:#516572}
 .stats{margin:16px 0;gap:8px 22px;padding:12px;background:#eef6f5;border-radius:8px}
 article{border-top:1px solid #dde5e8;padding:12px 0}
 h3{margin:0 0 6px;font-size:15px}
 small{display:inline-block;color:#116964;background:#e2f4ef;border-radius:12px;margin-left:5px;padding:4px 8px;font-size:12px}
 small.removed{color:#983e20;background:#fff0e8}
 .field{display:grid;grid-template-columns:7rem 1fr auto 1fr;gap:10px;padding:4px 0}
 .field bdi{white-space:pre-wrap}
 p{line-height:1.5;margin:8px 0}
 .buttons{margin-top:16px}
 button{color:#24535d;background:white;border:1px solid #aec4ca;border-radius:6px;padding:8px 14px;min-height:44px;font-size:14px}
 button.apply{margin-left:auto;background:#116964;color:white;border-color:#116964;font-weight:bold}
 button:focus-visible{outline:3px solid #276ac2;outline-offset:3px}
 @media(max-width:650px){.field{grid-template-columns:1fr auto 1fr}.field span:first-child{grid-column:1/-1}button{width:100%}}
</style>
