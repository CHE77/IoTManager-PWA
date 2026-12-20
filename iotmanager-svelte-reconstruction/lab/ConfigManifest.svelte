<script>
 import {onDestroy} from 'svelte';
 export let transport;
 const documents=[
  ['items','Каталог модулей'],['widgets','Каталог виджетов'],
  ['config','Элементы'],['layout','Раскладка'],['scenario','Сценарий']
 ];
 let snapshot=null,busy=false,error=false,active=true;
 onDestroy(()=>{active=false;snapshot=null});
 async function read(){
  if(busy||!active)return;
  busy=true;
  snapshot=null;
  error=false;
  try{
   const data=await transport.ready && await transport.read();
   if(!active || performance.now()>=transport.expiresAt)return;
   if(data)snapshot=data;
   else error=true;
  }catch{error=true}
  finally{busy=false}
 }
 $: total=snapshot?documents.reduce((n,[key])=>n+snapshot[key],0):0;
</script>

<section class="panel manifest" aria-label="Размеры документов">
 <button disabled={busy} on:click={read}>{busy?'Чтение…':snapshot?'Обновить сводку':'Получить сводку'}</button>
 {#if error}<p role="alert">Сводка недоступна. Проверьте срок действия разрешения и повторите чтение.</p>{/if}
 {#if snapshot}
  <h2>Поколение {snapshot.generation}</h2>
  <dl>
   {#each documents as [key,label]}
    <div><dt>{label}</dt><dd>{snapshot[key].toLocaleString('ru-RU')} Б</dd></div>
   {/each}
   <div class="total"><dt>Всего</dt><dd>{total.toLocaleString('ru-RU')} Б</dd></div>
  </dl>
  <p role="status">Получена сводка · {snapshot.length} Б JSON</p>
 {/if}
 <p>Здесь показаны только размеры. Содержимое документов не загружается.</p>
</section>

<style>
 .manifest{padding:18px;color:#263b47}
 h2{font-size:18px;margin:16px 0 6px}
 dl{margin:0}
 dl div{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid #dde5e8}
 dd{margin:0;font-variant-numeric:tabular-nums;white-space:nowrap}
 .total{font-weight:bold;color:#116964}
 p{font-size:14px;line-height:1.5;color:#536673;margin:12px 0 0}
 button{min-height:44px;padding:10px 16px;font-size:15px;font-weight:600;border:0;border-radius:6px;background:#116964;color:white;cursor:pointer}
 button:disabled{opacity:.6}
 @media(max-width:480px){button{width:100%}}
</style>
