<script>
 import {onDestroy} from 'svelte';
 import {ownerName} from './ownerName.js';
 import NameDraft from './NameDraft.svelte';

 export let epoch;
 export let pendingId;
 let snapshot = null;
 let result = null;
 let busy = false;
 let closed = false;
 onDestroy(() => { closed = true; });

 const messages = {
  APPLIED:'Название сохранено и проверено.',
  CONFIRMED:'Сохранение подтверждено. Позже имя могло измениться.',
  UNCHANGED:'Имя уже совпадает.',
  CONFLICT:'Версия изменилась в другой вкладке. Ваш вариант не записан.',
  UNCONFIRMED:'Запись не подтверждена. Сверьте текущее имя перед новым изменением.',
  UNKNOWN:'Результат неизвестен. Начните новую сессию и проверьте запись.',
  LOST:'Ответ не получен. Проверьте результат без повторной записи.',
  FAILED:'Операция не выполнена. Загрузите актуальные данные.'
 };

 async function run(change) {
  if (busy || closed || (change && pendingId)) return;
  busy = true;
  result = null;
  try {
   if (change) pendingId = crypto.randomUUID().replaceAll('-','');
   const reply = await ownerName(epoch,pendingId,change);
   if (closed) return;
   snapshot = null;
   if (['CURRENT','APPLIED','CONFIRMED','UNCHANGED'].includes(reply.status)) {
    snapshot = reply;
    pendingId = '';
    if (reply.status !== 'CURRENT') result = reply;
   } else if (['CONFLICT','UNCONFIRMED'].includes(reply.status)) {
    pendingId = '';
    result = reply;
   } else {
    // A failed status query must not discard the outstanding operation.
    if (change && reply.status !== 'UNKNOWN') pendingId = '';
    result = {status:reply.status === 'UNKNOWN' ? 'UNKNOWN' : pendingId ? 'LOST' : 'FAILED'};
   }
  } catch {
   if (closed) return;
   snapshot = null;
   result = {status:pendingId ? 'LOST' : 'FAILED'};
  } finally { busy = false; }
 }
</script>

<section aria-label="Локальное изменение названия">
 <div role="status">
  {#if busy}
   <p>Ожидаем ответ стенда…</p>
  {:else if result}
   <p>{messages[result.status]}
    {#if result.revision}
     Сейчас «<bdi>{result.name}</bdi>» · версия {result.revision}.
    {/if}
   </p>
  {/if}
 </div>
 {#if snapshot}
  {#key snapshot}<NameDraft {snapshot} save={run} {busy}/>{/key}
 {:else}
  <button type="button" disabled={busy} on:click={() => run()}>
   {pendingId ? 'Проверить результат' : result ? 'Загрузить актуальное' : 'Изменить имя на стенде'}
  </button>
 {/if}
</section>

<style>
 section{margin-top:12px}
 p{line-height:1.5;overflow-wrap:anywhere}
 bdi{white-space:pre-wrap;font-weight:600}
 button{min-height:44px;padding:10px 16px;font-size:15px;font-weight:600;color:#0d6765;background:white;border:1px solid #b5c5cd;border-radius:6px}
 button:disabled{opacity:.6}
 button:focus-visible{outline:3px solid #276ac2;outline-offset:4px}
 @media(max-width:480px){button{width:100%}}
</style>
