<script>
 import {tick} from 'svelte';
 import DashboardMenu from './DashboardMenu.svelte';
 import Panel from './Panel.svelte';import Widget from './Widget.svelte';import {widgetId} from '../lib/widgets.js';
 import DisplayOrder from './DisplayOrder.svelte';
 import {dashboardItems,displayTab,ordered,orderedPages} from '../lib/displayOrder.js';
 export let storageKey='';
 export let tabMenu=false;
 export let selected='',menu=null;
 let order=[],pageOrder=[],scope=storageKey,grid;
 async function choose(page){
  selected=page;
  await tick();
  grid?.focus({preventScroll:true});
  grid?.scrollIntoView({block:'start'});
 }
 export let layout=[];export let values={};export let charts={};export let onControl=()=>{};export let readOnly=false;export let testToggle=false;export let controlIds=[];
 $: items=dashboardItems(layout);
 $: visible=ordered(items,order).flatMap(row=>row.date?[row.widget,row.date]:[row.widget]);
 $: pages=orderedPages(visible.map(displayTab),pageOrder);
 $: if(scope!==storageKey||!pages.includes(selected)){
  scope=storageKey;
  selected='';
 }
 $: shown=tabMenu&&selected?[selected]:pages;
</script>
{#if !visible.length}<Panel title="Ваша панель управления пуста">Добавьте новые элементы в конфигураторе.</Panel>{/if}
<DisplayOrder {items} {storageKey} {selected} {pageOrder} bind:order grouped/>
{#if tabMenu}
 {#key storageKey}<DashboardMenu bind:this={menu} bind:pageOrder {storageKey} {pages} {selected} onSelect={choose}/>{/key}
{/if}
<div class="dashboard-grid" bind:this={grid} tabindex="-1" role="region" aria-label={selected||'Все вкладки'}>{#each shown as page (page)}<Panel title={page}>{#each visible.filter(w=>displayTab(w)===page) as w (w.topic+'-'+w.widget)}<Widget {w} value={values[widgetId(w)]??w.status} rows={charts[w.topic]||[]} {onControl} disabled={readOnly&&!((w.widget==='toggle'&&testToggle&&widgetId(w)==='vbtn34')||controlIds.includes(widgetId(w)))}/>{/each}</Panel>{/each}</div>
<style>
 .dashboard-grid{scroll-margin-top:104px}
 .dashboard-grid:focus-visible{outline:2px solid #116964;outline-offset:2px}
</style>
