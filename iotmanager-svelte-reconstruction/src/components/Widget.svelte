<script>
 import ChartWidget from './ChartWidget.svelte';
 import {widgetId,active,colorFor,rangeSpec,rangeDisplay,percent,optionsFor,pieValues,palette,inputDisplay} from '../lib/widgets.js';
 export let w={};export let value=undefined;export let rows=[];export let onControl=()=>{};export let disabled=false;
 let draft=null;
 $: label=w.descr||w.label||w.name;
 $: spec=rangeSpec(w);
 $: p=percent(w,value);
 $: pie=pieValues(value);
 $: sum=pie.reduce((a,b)=>a+b,0);
 $: pieSegments=pie.map((v,i)=>({v,i,start:sum?100*pie.slice(0,i).reduce((a,b)=>a+b,0)/sum:0,size:sum?100*v/sum:0}));
 function send(v){if(disabled)return;onControl(widgetId(w),String(v));}
 function slide(e){draft=e.currentTarget.value;}
 function commit(e){const raw=e.currentTarget.value;draft=null;send(raw);}
</script>
{#if w.widget==='chart'}<ChartWidget {w} {rows}/>
{:else if w.widget==='range'}
 <div class="range-widget"><div class="widget" style:color={w.descrColor||undefined}><span>{label}</span><strong>{rangeDisplay(w,draft??value)} {w.after||''}</strong></div><input {disabled} type="range" aria-label={label} min={Math.ceil(spec.rawMin)} max={Math.max(Math.ceil(spec.rawMin),Math.floor(spec.rawMax))} step="1" value={draft??value??spec.rawMin} on:input={slide} on:change={commit}/></div>
{:else if w.widget==='progress-line'}
 <div class="meter-widget"><div class="widget"><span>{label}</span><strong>{p===null?'—':value} {w.after||''}</strong></div><div class="progress-track" role="progressbar" aria-label={label} aria-valuenow={p??undefined}><div style:width={(p??0)+'%'} style:background={colorFor(w,value)||'#45ccce'}></div></div></div>
{:else if w.widget==='progress-round'||w.widget==='fillgauge'}
 <div class="meter-widget"><div class="widget-title">{label}</div><svg viewBox="0 0 120 100" role="img" aria-label={label}>
 {#if w.widget==='fillgauge'}<defs><clipPath id={'gauge-'+widgetId(w)}><circle cx="60" cy="50" r="39"/></clipPath></defs><circle cx="60" cy="50" r="40" fill="#f3f4f6" stroke={w.circleColor||'#0891b2'} stroke-width="3"/><rect x="20" y={90-(p??0)*0.8} width="80" height={(p??0)*0.8} fill={w.waveColor||'#22d3ee'} clip-path={'url(#gauge-'+widgetId(w)+')'}/>
 {:else if active(w.semicircle)}<path d="M 20 62 A 40 40 0 0 1 100 62" pathLength="100" stroke={w.background||'#e5e7eb'} stroke-width="10" fill="none"/><path d="M 20 62 A 40 40 0 0 1 100 62" pathLength="100" stroke={colorFor(w,value)||'#45ccce'} stroke-width="10" stroke-dasharray={`${p??0} 100`} fill="none"/>
 {:else}<circle cx="60" cy="50" r="39" pathLength="100" stroke={w.background||'#e5e7eb'} stroke-width="10" fill="none"/><circle cx="60" cy="50" r="39" pathLength="100" stroke={colorFor(w,value)||'#45ccce'} stroke-width="10" stroke-dasharray={`${p??0} 100`} transform="rotate(-90 60 50)" fill="none"/>{/if}
 <text x="60" y="54" font-size="16" font-weight="bold" text-anchor="middle" fill="#374151">{p===null?'—':Math.round(p)+'%'}</text></svg></div>
{:else if w.widget==='pie'}
 <div class="meter-widget"><div class="widget-title">{label}</div>{#if sum>0}<svg viewBox="0 0 120 100" role="img" aria-label={label}><circle cx="60" cy="50" r="25" fill="none" stroke="#e5e7eb" stroke-width="45"/>{#each pieSegments as s}<circle cx="60" cy="50" r="25" pathLength="100" fill="none" stroke={palette[s.i%palette.length]} stroke-width="45" stroke-dasharray={`${s.size} ${100-s.size}`} stroke-dashoffset={-s.start} transform="rotate(-90 60 50)"/>{/each}</svg><div class="chart-legend">{#each pie as v,i}<span><i style:background={palette[i%palette.length]}></i>{w.labels?.[i]??i+1}: {v}</span>{/each}</div>{:else}<p class="hint">Нет данных диаграммы</p>{/if}</div>
{:else if w.widget==='nil'}
{:else}<div class="widget"><span style:color={w.descrColor||undefined}>{label}</span>
 {#if w.widget==='toggle'}<button {disabled} class="switch" class:on={active(value)} role="switch" aria-checked={active(value)} aria-label={label} on:click={()=>send(active(value)?'0':'1')}><span></span></button>
 {:else if w.widget==='btn'}<button {disabled} class="widget-button" on:click={()=>send(w.send??'1')}>{w.label||'Кнопка'}</button>
 {:else if w.widget==='input'}<input {disabled} aria-label={label} type={['number','date','time','text'].includes(w.type)?w.type:'text'} step={w.type==='number'?'any':undefined} value={inputDisplay(w,value)} on:change={e=>send(e.currentTarget.value)}>
 {:else if w.widget==='select'}<select {disabled} aria-label={label} value={String(value??w.status??'')} on:change={e=>send(e.currentTarget.value)}>{#each optionsFor(w) as o}<option value={o.value}>{o.label}</option>{/each}</select>
 {:else if w.widget==='anydata'}<strong style:color={colorFor(w,value)}>{value??'—'} {w.after||''}</strong>
 {:else}<span class="hint">Неизвестный виджет: {w.widget||'—'}</span>{/if}</div>{/if}
