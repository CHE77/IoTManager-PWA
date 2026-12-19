<script>
 import {nameLimit, previewName} from '../src/lib/settingsName.js';

 export let snapshot;
 export let save = null;
 export let busy = false;
 let confirming = false;
 let value = snapshot.name;
 const errors = {
  empty:'Введите название устройства.',
  space:'Уберите пробел в начале или конце названия.',
  character:'Название содержит недопустимый символ.',
  length:'Сократите название до 96 байт в UTF-8.'
 };
 $: preview = previewName(snapshot,value);
</script>

<section class="panel name-draft" aria-label="Черновик названия">
 <div class="heading">
  <h2>Изменить название</h2>
  <span>{save ? 'Версия ' + snapshot.revision : 'Черновик'}</span>
 </div>
 {#if save}
  <p>Изменится только название тестового контроллера. Оно сохранится до остановки стенда.</p>
 {:else}
  <p>Только предпросмотр. Данные не отправляются на контроллер. Обновление настроек очистит черновик.</p>
 {/if}
 <div class="row">
  <label for="draft-name">Новое название</label>
  <small class:invalid={preview.bytes > nameLimit}>{preview.bytes} / {nameLimit} байт</small>
 </div>
 <input id="draft-name" type="text" bind:value disabled={busy || confirming} autocomplete="off" spellcheck="false"
   aria-invalid={Boolean(preview.issue)} aria-describedby="draft-status"/>
 <div id="draft-status" role="status">
  {#if preview.issue}
   <p class="invalid">{errors[preview.issue]}</p>
  {:else if preview.change}
   <dl>
    <div><dt>Было</dt><dd><bdi>{preview.change.before}</bdi></dd></div>
    <div><dt>Станет</dt><dd><bdi>{preview.change.after}</bdi></dd></div>
   </dl>
  {:else}
   <p>Название не изменено.</p>
  {/if}
 </div>
 {#if save && confirming && preview.change}
  <p>Сохранить название «<bdi>{preview.change.after}</bdi>» на стенде?</p>
  <button class="primary" type="button" disabled={busy} on:click={() => save(preview.change)}>Подтвердить</button>
  <button type="button" disabled={busy} on:click={() => confirming = false}>Отмена</button>
 {:else if value !== snapshot.name}
  {#if save && preview.change}
   <button class="primary" type="button" disabled={busy} on:click={() => confirming = true}>Сохранить на стенде</button>
  {/if}
  <button type="button" disabled={busy} on:click={() => value = snapshot.name}>Вернуть исходное</button>
 {/if}
</section>

<style>
 .name-draft{padding:16px;margin-top:14px;color:#263b47;overflow-wrap:anywhere}
 .heading,.row{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px}
 h2{margin:0;padding:0;border:0;font-size:15px}
 span{color:#7c4a0c;background:#fff3da;border-radius:20px;padding:5px 10px;font-size:12px}
 p,small,dt{color:#536673;font-size:13px;line-height:1.5}
 p{margin:10px 0}
 .row{margin:16px 0 6px}
 label{font-weight:600}
 input{width:100%;min-height:44px;font-size:16px;padding:10px;border:1px solid #b5c5cd;border-radius:6px;background:white;color:inherit}
 input[aria-invalid=true]{border-color:#b54424}
 .invalid{color:#a33618}
 dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:14px 0}
 dd{margin:4px 0 0;white-space:pre-wrap;font-weight:600}
 button{min-height:44px;background:white;border:1px solid #b5c5cd;color:#0d6765;border-radius:6px;padding:8px 14px}
 .primary{color:white;background:#116964;margin:0 4px 6px 0}
 button:disabled{opacity:.6}
 button:focus-visible,input:focus-visible{outline:3px solid #276ac2;outline-offset:3px}
 @media(max-width:480px){dl{grid-template-columns:1fr}button{width:100%}}
</style>
