<script>
 import {onMount} from 'svelte';
 import Widget from './Widget.svelte';
 import {ordered} from '../lib/displayOrder.js';
 export let order=[];
 export let preview;
 export let onClose;
 let dialog,original=false,page='';
 $: panel=original?preview.original:preview.draft;
 $: pages=panel.pages.filter(p=>!page||p.name===page);
 function selectPanel(before){
  original=before;
  if(!(before?preview.original:preview.draft).pages.some(p=>p.name===page))page='';
 }
 onMount(()=>dialog.showModal());
</script>

<dialog bind:this={dialog} aria-labelledby="preview-heading" on:close={onClose}>
 <div class="heading">
  <h2 id="preview-heading">Предпросмотр панели</h2>
  <button on:click={()=>dialog.close()}>Закрыть</button>
 </div>
 <div class="body">
  <div class="filters">
   {#if preview.original}
    <div class="versions">
     <button aria-pressed={!original} on:click={()=>selectPanel(false)}>Черновик</button>
     <button aria-pressed={original} on:click={()=>selectPanel(true)}>Исходная панель</button>
    </div>
   {/if}
   {#if panel.pages.length>1}
    <select aria-label="Вкладка панели" bind:value={page}>
     <option value="">Все вкладки</option>
     {#each panel.pages as p}<option value={p.name}>{p.name}</option>{/each}
    </select>
   {/if}
  </div>
  <p class="summary" role="status">
   <span>Вкладок — {panel.pages.length}</span>
   <span>Виджетов — {panel.count}</span>
   {#if panel.hidden.length}<span>Без виджета — {panel.hidden.length}</span>{/if}
  </p>
  <p class="hint">Макет без показаний. Управление отключено.</p>
  {#if panel.count}
   <div class="dashboard-grid">
    {#each pages as p (p.name)}
     <section class="panel">
      <h2>{p.name}</h2>
      <div class="panel-body">
       {#each ordered(p.rows,order) as row (row.widget.topic)}
        <div class="binding">
         <Widget w={row.widget} disabled/>
         <small><code>{row.id}</code> · {row.date?'Дата графика':row.widget.name}</small>
        </div>
       {/each}
      </div>
     </section>
    {/each}
   </div>
  {:else}
   <p>На панели нет виджетов.</p>
  {/if}
  {#if panel.hidden.length}
   <details>
    <summary>Элементы без виджета ({panel.hidden.length})</summary>
    <ul>{#each ordered(panel.hidden,order,id=>id) as id}<li><code>{id}</code></li>{/each}</ul>
   </details>
  {/if}
 </div>
</dialog>

<style>
 dialog{width:min(1100px,96vw);max-width:96vw;max-height:90dvh;border:0;border-radius:12px;padding:0;background:#f4f5f7;color:inherit;overflow-wrap:anywhere;overscroll-behavior:contain}
 dialog::backdrop{background:#17263880}
 .heading,.filters,.versions{display:flex;align-items:center;gap:8px}
 .heading{position:sticky;top:0;z-index:1;background:white;justify-content:space-between;border-bottom:1px solid #dce2e8;padding:10px 16px}
 .heading h2{font-size:18px;margin:0}
 .body{padding:16px}
 .filters{flex-wrap:wrap;justify-content:space-between}
 .versions{gap:4px}
 button,select{height:auto;min-height:44px;max-width:100%;min-width:0;white-space:normal}
 button[aria-pressed=true]{color:white;background:#116964;border-color:#116964}
 .summary{display:flex;flex-wrap:wrap;gap:4px 16px;font-weight:bold;margin:12px 0 4px}
 .dashboard-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr))}
 .hint{margin:0 0 16px}
 .binding+.binding{border-top:1px solid #e0e3e7;margin-top:12px;padding-top:8px}
 .binding :global(:disabled){cursor:default;pointer-events:none;max-width:100%;min-width:0}
 .binding :global(.widget strong){white-space:normal}
 small{color:#586578}
 code{font-weight:bold}
 summary{cursor:pointer;padding:8px 0}
 @media(max-width:639px){
  .heading,.body{padding:10px}
  .heading h2{font-size:16px}
  .versions,select{width:100%}
  .versions button{flex:auto}
 }
</style>
