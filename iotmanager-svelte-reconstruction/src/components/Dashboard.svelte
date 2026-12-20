<script>
 import Panel from './Panel.svelte';import Widget from './Widget.svelte';import {widgetId} from '../lib/widgets.js';
 import DisplayOrder from './DisplayOrder.svelte';
 import {dashboardItems,ordered} from '../lib/displayOrder.js';
 export let storageKey='';
 let order=[];
 export let layout=[];export let values={};export let charts={};export let onControl=()=>{};export let readOnly=false;export let testToggle=false;export let controlIds=[];
 $: items=dashboardItems(layout);
 $: visible=ordered(items,order).flatMap(row=>row.date?[row.widget,row.date]:[row.widget]);
 $: pages=[...new Set(visible.map(w=>w.page||'Без вкладки'))].sort();
</script>
{#if !visible.length}<Panel title="Ваша панель управления пуста">Добавьте новые элементы в конфигураторе.</Panel>{/if}
<DisplayOrder {items} {storageKey} bind:order grouped/>
<div class="dashboard-grid">{#each pages as page}<Panel title={page}>{#each visible.filter(w=>(w.page||'Без вкладки')===page) as w (w.topic+'-'+w.widget)}<Widget {w} value={values[widgetId(w)]??w.status} rows={charts[w.topic]||[]} {onControl} disabled={readOnly&&!((w.widget==='toggle'&&testToggle&&widgetId(w)==='vbtn34')||controlIds.includes(widgetId(w)))}/>{/each}</Panel>{/each}</div>
