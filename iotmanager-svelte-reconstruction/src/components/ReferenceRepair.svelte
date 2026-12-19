<script>
 import {onMount} from 'svelte';
 export let plan;
 export let busy;
 export let onApply;
 export let onClose;
 let dialog,error='';
 let selected=plan.groups.map(c=>c.from);
 $: total=plan.groups.reduce((n,c)=>selected.includes(c.from)?n+c.count+c.loggers.length:n,0);
 onMount(()=>dialog.showModal());
 function apply(){
  if(!total||busy)return;
  try{onApply(selected)}
  catch(e){error=e.message}
 }
</script>

<dialog bind:this={dialog} on:close={onClose} aria-labelledby="repair-heading">
 <h2 id="repair-heading">Замена ссылок на ID</h2>
 <div class="body">
  {#if plan.groups.length}
   <p>Выберите замены для черновика. Записи в Web Lab не будет.</p>
   {#each plan.groups as c (c.from)}
    <label>
     <input type="checkbox" bind:group={selected} value={c.from} disabled={busy}>
     <span>
      <strong><bdi>{c.from}</bdi> → <bdi>{c.to}</bdi></strong>
      {#if c.count}<span>В сценарии — {c.count} · {c.lines.length===1?'Строка':'Строки'} {c.lines.join(', ')}</span>{/if}
      {#if c.loggers.length}<span>Loging.logid · {c.loggers.join(', ')}</span>{/if}
     </span>
    </label>
   {/each}
  {:else}
   <p>Подходящих ссылок в сценарии и Loging.logid нет.</p>
  {/if}
  {#if plan.skipped.length}
   <p class="warning">Проверьте вручную. Эти ID пересекаются с другими элементами или имеют особое значение в сценарии.</p>
   {#each plan.skipped as c}<div><bdi>{c.from}</bdi> → <bdi>{c.to}</bdi></div>{/each}
  {/if}
  {#if error}<p role="alert" class="error">{error}</p>{/if}
 </div>
 <div class="buttons">
  <button type="button" on:click={()=>dialog.close()}>{plan.groups.length?'Отмена':'Закрыть'}</button>
  {#if plan.groups.length}
   <button type="button" class="apply" disabled={!total||busy} on:click={apply}>Заменить в черновике ({total})</button>
  {/if}
 </div>
</dialog>

<style>
 dialog{width:min(32rem,95vw);max-width:95vw;max-height:90dvh;padding:0;border:0;border-radius:12px;color:#334155;overflow-wrap:anywhere}
 dialog[open]{display:flex;flex-direction:column}
 dialog::backdrop{background:#17263880}
 h2{font-size:18px;margin:0;padding:16px 16px 0}
 .body{overflow:auto;padding:0 16px 12px;overscroll-behavior:contain}
 p{line-height:1.45}
 label{display:flex;align-items:flex-start;gap:10px;padding:12px 4px;border-top:1px solid #e0e3e7;cursor:pointer}
 input{accent-color:#116964;width:20px;height:20px;margin:0;flex:none}
 strong{font-size:16px}
 span span{display:block;color:#526476;margin-top:5px;line-height:1.35}
 .warning{color:#91411e}
 .buttons{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;padding:12px;border-top:1px solid #e0e3e7}
 button{height:auto;min-height:44px;white-space:normal}
 .apply{background:#116964;color:white}
 button:disabled{opacity:.55}
 @media(max-width:420px){button{width:100%}}
</style>
