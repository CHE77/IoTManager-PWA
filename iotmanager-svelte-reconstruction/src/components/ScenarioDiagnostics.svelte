<script>
 export let result;
 export let onJump;
 export let busy=false;
</script>

<div class="diagnostics" class:warning={result.issues.length>0}>
 <div role="status">
  <strong>{!result.complete?'Проверка остановлена':result.issues.length?'Проверьте сценарий':'Замечаний по ссылкам нет'}</strong>
  <p>Блоков верхнего уровня — {result.rules} · Ссылок на элементы — {result.references}</p>
 </div>
 {#if result.issues.length}
  <ol>
   {#each result.issues as issue}
    <li><button type="button" disabled={busy} on:click={()=>onJump(issue)}>
     <b>Строка {issue.line}</b> <span>{issue.message}</span>
    </button></li>
   {/each}
  </ol>
 {/if}
 <p>Локальная проверка без запуска. Сетевые ID, команды и аргументы требуют ручной проверки.</p>
</div>

<style>
 .diagnostics{background:#edf8f5;color:#22534c;border-radius:8px;padding:12px;margin:10px 0;overflow-wrap:anywhere}
 .warning{background:#fff5e8;color:#80401f}
 p{font-size:13px;line-height:1.45;margin:5px 0 0}
 ol{padding:0;list-style:none;max-height:16rem;overflow:auto;margin:8px 0}
 button{display:flex;align-items:baseline;gap:10px;width:100%;min-height:44px;height:auto;text-align:left;white-space:normal;border:0;border-top:1px solid #ebd9c9;border-radius:0;padding:10px 4px;color:inherit;background:transparent;font-weight:400;line-height:1.4}
 b{white-space:nowrap;text-decoration:underline;text-underline-offset:3px}
 span{min-width:0}
 button:hover,button:focus-visible{background:white}
</style>
