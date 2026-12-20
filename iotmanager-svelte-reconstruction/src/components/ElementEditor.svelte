<script>
 import ModuleInfo from "./ModuleInfo.svelte";
 import {modifierValue} from '../lib/configDraft.js';
 export let editableOrder=false;
 export let onValid=()=>{};
 let invalid=new Map();
 export let item; export let removable=true; export let physicalTest=false; export let widgets=[]; export let onChange=()=>{}; export let onRemove=()=>{}; export let onOrder=()=>{};
 let expanded=false,info=false,modifier=false,key='',value='',error='';
 const hidden=new Set(['type','subtype','id','widget','page','descr','show','customModifiers','order']);
 function change(k,v){onChange({...item,[k]:v})}
 function addModifier(){if(Object.hasOwn(item,key)||!key.trim()||hidden.has(key)||['__proto__','constructor','prototype'].includes(key)){error='Недопустимое имя';return}change(key,value);key='';value='';modifier=false;error=''}
 function editValue(k,v){
  try{change(k,modifierValue(item[k],v));invalid.delete(k)}
  catch(e){invalid.set(k,{value:v,message:e.message})}
  invalid=new Map(invalid);onValid(!invalid.size);
 }
</script>
<tr class="item"><td>{item.subtype}</td>
<td data-title="ID"><input aria-label="Id" disabled={physicalTest} value={item.id} on:input={e=>change('id',e.currentTarget.value)}></td>
<td data-title="Виджет"><select aria-label="Виджет" disabled={physicalTest} value={item.widget} on:change={e=>change('widget',e.currentTarget.value)}><option value="">—</option><option value="nil">nil</option>{#if item.widget&&item.widget!=='nil'&&!widgets.some(w=>w.name===item.widget)}<option value={item.widget}>{item.widget}</option>{/if}{#each widgets as w}{#if w.name!=='nil'}<option value={w.name}>{w.label||w.name}</option>{/if}{/each}</select></td>
<td data-title="Вкладка"><input aria-label="Вкладка" disabled={physicalTest} value={item.page??''} on:input={e=>change('page',e.currentTarget.value)}></td>
<td data-title="Название"><input aria-label="Название" disabled={physicalTest&&item.id!=='vbtn34'} value={item.descr??''} on:input={e=>change('descr',e.currentTarget.value)}></td>
<td><button class="small icon-action expand-action" title="Модификаторы" aria-label="Модификаторы" disabled={physicalTest} aria-expanded={expanded} on:click={()=>expanded=!expanded}>•••</button></td>
<td><button class="small icon-action danger" aria-label="Удалить" title="Удалить" disabled={!removable} on:click={onRemove}>×</button></td>
<td><button class="small icon-action info-action" aria-label="Информация" title="Информация" on:click={()=>info=true}>i</button></td></tr>
{#if info}<tr><td colspan="8"><ModuleInfo {item} onClose={()=>info=false}/></td></tr>{/if}
{#if expanded}<tr><td colspan="8"><div class="modifiers">
 <div class="modifier">
  <label for={'mod-'+item.id+'-order'}>Порядок (order)</label>
  <input id={'mod-'+item.id+'-order'} type="number" step="any" value={item.order??0}
   disabled={!editableOrder} on:change={e=>{
    const value=e.currentTarget.valueAsNumber;
    if(Number.isFinite(value))change('order',typeof item.order==='string'?String(value):value);
    else e.currentTarget.value=item.order??0;
   }}/>
  <small>Меньшие числа идут первыми. При совпадении — по названию.</small>
 </div>
 {#each Object.entries(item).filter(([k])=>!hidden.has(k)) as [k,v]}<div class="modifier"><label for={'mod-'+item.id+'-'+k}>{#if k.startsWith('btn-')}<button class="small" on:click={()=>onOrder(item.id,k.slice(4),v)}>{k.slice(4)}</button>{:else}{k}{/if}</label>{#if !k.startsWith('btn-')||v!=='nil'}<input id={'mod-'+item.id+'-'+k} value={invalid.get(k)?.value??(typeof v==='object'?JSON.stringify(v):v??'')} aria-invalid={invalid.has(k)} on:change={e=>editValue(k,e.currentTarget.value)}>{#if invalid.has(k)}<span role="alert" class="error">{invalid.get(k).message}</span>{/if}{/if}</div>{/each}<div class="modifier"><span>Свой модификатор</span><button class="small" on:click={()=>modifier=!modifier}>+</button></div>{#if modifier}<div class="modifier"><input aria-label="Имя модификатора" placeholder="Имя" bind:value={key}><input aria-label="Значение модификатора" placeholder="Значение" bind:value><button on:click={addModifier}>✓</button></div>{/if}{#if error}<p class="error">{error}</p>{/if}</div></td></tr>{/if}

<style>
 @media(max-width:639px){
  tr.item{display:grid;grid-template-columns:1fr repeat(3,44px);align-items:center;border-top:1px solid #d9e3e7;padding:8px 0}
  tr.item td:first-child{width:auto;text-align:left;font-size:15px;font-weight:600;overflow-wrap:anywhere}
  tr.item td[data-title]{display:grid;grid-column:1/-1;grid-template-columns:76px minmax(0,1fr);align-items:center;order:1;text-align:left}
  td[data-title]::before{content:attr(data-title);font-size:13px;color:#516572}
  tr.item td[data-title] input,tr.item td[data-title] select{height:42px;font-size:16px}
  tr.item td:nth-last-child(-n+3):not([colspan]),tr.item td .icon-action{width:44px;height:44px}
  tr:not(.item),tr:not(.item) td[colspan]{display:block;min-width:0}
  .modifier{flex-wrap:wrap;overflow-wrap:anywhere}
  .modifiers .modifier input{min-width:120px;height:42px;flex-grow:1;font-size:16px}
 }
</style>
