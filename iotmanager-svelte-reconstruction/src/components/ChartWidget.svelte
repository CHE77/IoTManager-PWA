<script>
 import {chartGeometry,axisTime} from '../lib/charts.js';
 import {palette} from '../lib/widgets.js';
 export let w={};export let rows=[];
 $: names=Array.isArray(w.series)&&w.series.length?w.series.map((s,i)=>s||`Ряд ${i+1}`):[w.descr||w.label||'Значение'];
 $: g=chartGeometry(rows,names.length,240,w.type==='bar');
 $: barWidth=g?Math.max(0.7,Math.min(18,250/Math.max(1,g.lines[0].points.length)/names.length)):1;
</script>
<div class="chart-widget">
 <div class="widget-title">{w.descr||w.label}</div>
 {#if g}
 <div class="chart-legend">{#each names as name,i}<span><i style:background={palette[i%palette.length]}></i>{name}</span>{/each}</div>
 <svg viewBox="0 0 320 143" role="img" aria-label={w.descr||'График'}>
 {#each [0,1,2,3,4] as i}<line x1="36" x2="304" y1={16+i*25} y2={16+i*25} stroke="#e5e7eb"/><text x="32" y={19+i*25} text-anchor="end" font-size="8" fill="#6b7280">{Number((g.hi-(g.hi-g.lo)*i/4).toPrecision(4))}</text>{/each}
 {#each g.lines as line,i}{#if w.type==='bar'}{#each line.points as p}{#if p.y!==null}<rect x={p.x+(i-names.length/2)*barWidth} y={Math.min(g.zero,p.y)} width={barWidth} height={Math.max(0.5,Math.abs(g.zero-p.y))} fill={palette[i%palette.length]}/>{/if}{/each}{:else}<path d={line.d} stroke={palette[i%palette.length]} stroke-width="1.5" fill="none"/>{#if line.points.length<=120&&w.pointRadius!==0}{#each line.points as p}{#if p.y!==null}<circle cx={p.x} cy={p.y} r="1.8" fill={palette[i%palette.length]}/>{/if}{/each}{/if}{/if}{/each}
 <text x="36" y="134" font-size="9" fill="#6b7280">{axisTime(g.first,w.dateFormat)}</text><text x="304" y="134" text-anchor="end" font-size="9" fill="#6b7280">{axisTime(g.last,w.dateFormat)}</text>
 </svg>
 <small class="hint">Точек: {g.n}{g.n>240?' (прореживание для отображения)':''}</small>
 {:else}<div class="chart-empty hint">Нет данных графика</div>{/if}
</div>
