<script>
 import {onDestroy} from 'svelte';
 export let transport;
 let snapshot=null,busy=false,error=false,active=true,modules=true,query='';
 onDestroy(()=>{active=false;snapshot=null});
 async function read(){
  if(busy||!active)return;
  busy=true;
  snapshot=null;
  query='';
  error=false;
  try{
   const result=await transport.ready && await transport.read();
   if(!active || performance.now()>=transport.expiresAt)return;
   if(result)snapshot=result;
   else error=true;
  }catch{error=true}
  finally{busy=false}
 }
 function select(value){modules=value;query=''}
 $: rows=snapshot?(modules?snapshot.items:snapshot.widgets):[];
 $: visible=rows.filter(row=>Object.values(row).some(v=>v.toLowerCase().includes(query.trim().toLowerCase())));
</script>

<section class="panel catalogs" aria-label="Каталоги модулей и виджетов">
 <button class="read" disabled={busy} on:click={read}>{busy?'Чтение…':snapshot?'Обновить каталоги':'Получить каталоги'}</button>
 {#if error}<p role="alert">Не удалось получить оба каталога целиком. Проверьте доступ и повторите чтение.</p>{/if}
 {#if snapshot}
  <p role="status">Поколение {snapshot.generation} · Оба каталога проверены</p>
  <div class="switcher">
   <button aria-pressed={modules} on:click={()=>select(true)}>Модули ({snapshot.items.length})</button>
   <button aria-pressed={!modules} on:click={()=>select(false)}>Виджеты ({snapshot.widgets.length})</button>
  </div>
  <input type="search" aria-label="Поиск в каталоге" placeholder="Поиск по ID или типу" bind:value={query}>
  <ul>
   {#each visible as row}
    <li>
     {#if modules}
      <strong>{row.subtype}</strong><span>{row.type} · <code>{row.id}</code></span>
     {:else}
      <strong>{row.name}</strong><code>{row.widget}</code>
     {/if}
    </li>
   {:else}
    <li>{query?'Совпадений нет':'Каталог пуст'}</li>
   {/each}
  </ul>
 {:else if busy}
  <p role="status">Получаем и проверяем все части…</p>
 {:else}
  <p>Загрузятся только описания доступных шаблонов.</p>
 {/if}
</section>

<style>
 .catalogs{padding:16px;color:#263b47}
 .switcher{display:flex;gap:6px;margin-bottom:10px}
 .switcher button{flex:1}
 button,input{border:1px solid #aec4ca;padding:10px;border-radius:6px;min-height:44px;font-size:15px;color:inherit;background:white}
 button{font-weight:600;cursor:pointer}
 input{width:100%;box-sizing:border-box}
 button[aria-pressed=true],.read{color:white;background:#116964;border-color:#116964}
 button:disabled{opacity:.6}
 p{color:#536673;line-height:1.45}
 ul{list-style:none;margin:8px 0 0;padding:0;overflow:auto;max-height:50vh}
 li{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;padding:12px 4px;border-bottom:1px solid #dde5e8;overflow-wrap:anywhere}
 code{color:#116964}
 @media(max-width:480px){.read{width:100%}.switcher button{padding:6px}}
</style>
