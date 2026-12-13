<script>
 import {onMount} from 'svelte';
 import {loadModuleDocs,findModuleDoc,entries,describe} from '../lib/moduleDocs.js';
 export let item; export let onClose;
 let doc=null,catalog=null,loading=true,error='',dialog;
 async function load(){loading=true;error='';try{catalog=await loadModuleDocs();doc=findModuleDoc(catalog,item);if(!doc)error='Описание этого модуля отсутствует в справочнике.'}catch(e){error=e.message}finally{loading=false}}
 onMount(()=>{dialog.showModal();load()});
 $: about=doc?.about||{};
 $: functions=Array.isArray(about.funcInfo)?about.funcInfo:entries(about.funcInfo).map(([name,v])=>typeof v==='object'?{name,...v}:{name,descr:v});
</script>
<dialog bind:this={dialog} class="module-dialog" on:cancel|preventDefault={onClose} aria-label="Информация о модуле">
 <div class="module-heading"><h2>Информация: {item.moduleName||item.subtype}</h2><button aria-label="Закрыть" on:click={onClose}>×</button></div>
 <div class="module-content">
 {#if loading}<p>Загрузка справочника…</p>{:else if error}<p class="error">{error}</p><p class="hint">Справочник создаётся из исходников прошивки командой <code>npm run docs</code>.</p><button class="original-button" on:click={load}>Повторить</button>{:else if doc}
 <h3>{about.title||doc.name}</h3><p><b>Название модуля:</b> {doc.name}</p>{#if about.moduleVersion}<p><b>Версия:</b> {describe(about.moduleVersion)}</p>{/if}{#if about.authorName}<p><b>Автор:</b> {describe(about.authorName)}</p>{/if}{#if about.moduleDesc}<p class="module-description"><b>Описание:</b> {describe(about.moduleDesc)}</p>{/if}{#if about.retInfo}<p><b>Возвращаемое значение:</b> {describe(about.retInfo)}</p>{/if}
 <h3>Параметры конфигурации</h3>{#if entries(about.propInfo).length}<dl class="module-props">{#each entries(about.propInfo) as [key,val]}<dt>{key}</dt><dd>{describe(val)}</dd>{/each}</dl>{:else}<p>Описание параметров отсутствует.</p>{/if}
 <h3>Функции сценария</h3>{#if functions.length}<ul class="module-functions">{#each functions as fn}<li><b>{fn?.name||'Функция'}</b><p>{describe(fn?.descr||fn?.description)}</p>{#if entries(fn?.params).length}<ol>{#each entries(fn.params) as [key,val]}<li>{Array.isArray(fn.params)?'':key+': '}{describe(val)}</li>{/each}</ol>{/if}</li>{/each}</ul>{:else}<p>В справочнике нет описания функций.</p>{/if}
 <p class="hint">{doc.path}<br>Ревизия: {catalog.revision}</p>{/if}
 </div><button class="original-button" on:click={onClose}>Закрыть</button>
</dialog>
