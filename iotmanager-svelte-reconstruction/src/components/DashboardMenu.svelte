<script>
 import {onDestroy,tick} from 'svelte';
 import DisplayOrder from './DisplayOrder.svelte';
 import {pageOrderKey} from '../lib/displayOrder.js';

 export let pages,selected,onSelect,storageKey,pageOrder=[];
 $: entries=pages.map(id=>({id}));
 let dialog,drawer,animation,closing=false;
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
 function slide(out){
  if(out&&animation&&!reduced.matches){
   animation.reverse();
   return animation.finished.catch(()=>{});
  }
  animation?.cancel();
  if(reduced.matches||!drawer.animate)return;
  animation=drawer.animate([{transform:'translateX(-100%)'},{transform:'translateX(0)'}],
   {direction:out?'reverse':'normal',duration:220,easing:'ease-out',fill:'both'});
  return animation.finished.catch(()=>{});
 }
 export function open(){
  if(dialog.open)return;
  dialog.showModal();
  drawer.querySelector('[aria-current="page"]')?.focus({preventScroll:true});
  drawer.querySelector('[aria-current="page"]')?.scrollIntoView({block:'nearest'});
  slide(false);
 }
 async function close(choice){
  if(closing||!dialog.open)return;
  closing=true;
  await slide(true);
  closing=false;
  if(!dialog?.open)return;
  dialog.close();
  if(choice!==undefined){
   await tick();
   onSelect(choice);
  }
 }
 function escape(event){
  if(!dialog.open||event.key!=='Escape'||event.defaultPrevented)return;
  event.preventDefault();
  if(event.repeat)return;
  const editor=dialog.querySelector('dialog[open]');
  if(editor)editor.close();
  else close();
 }
 onDestroy(()=>animation?.cancel());
</script>

<svelte:window on:keydown={escape}/>
<dialog class="tab-dialog" bind:this={dialog} aria-label="Вкладки панели" on:cancel|preventDefault={event=>event.cancelable&&close()}>
 <div class="drawer" bind:this={drawer}>
  <div class="title"><strong>Вкладки</strong><button type="button" aria-label="Закрыть меню" on:click={()=>close()}>×</button></div>
  <nav aria-label="Выбор вкладки">
   <button type="button" aria-current={!selected?'page':undefined} on:click={()=>close('')}>Все вкладки</button>
   {#each pages as page (page)}
    <button type="button" aria-current={selected===page?'page':undefined} on:click={()=>close(page)}><bdi>{page}</bdi></button>
   {/each}
  </nav>
  <DisplayOrder tabs items={entries} storageKey={pageOrderKey(storageKey)} bind:order={pageOrder}/>
 </div>
 <button class="shade" type="button" aria-label="Закрыть список вкладок" tabindex="-1" on:click={()=>close()}></button>
</dialog>

<style>
 .tab-dialog{position:fixed;inset:0;margin:0;padding:0;border:0;width:100%;max-width:none;height:100%;max-height:none;background:transparent;overflow:hidden}
 .tab-dialog[open]{display:flex}
 .tab-dialog::backdrop{background:#17263866}
 .drawer{display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain;width:min(280px,82vw);background:#eceff1;color:#374151;box-shadow:2px 0 12px #0003;padding-bottom:env(safe-area-inset-bottom)}
 .drawer :global(.tab-order){position:sticky;bottom:0;flex-shrink:0;margin-top:auto;border:0;border-top:1px solid #cfd8dc;border-radius:0;background:white;font-weight:600}
 .title{z-index:1;position:sticky;top:0;display:flex;align-items:center;justify-content:space-between;padding:calc(6px + env(safe-area-inset-top)) 8px 6px 18px;background:#fff;border-bottom:1px solid #cfd8dc}
 .title button{width:44px;font-size:26px}
 nav{display:flex;flex-direction:column;gap:2px;padding:8px 0}
 button{background:transparent;color:inherit;border:none;border-radius:0;height:auto;min-height:44px}
 nav button{text-align:left;padding:12px 18px;white-space:normal;overflow-wrap:anywhere;font-size:16px;line-height:1.35;scroll-margin:64px 0 58px}
 nav button:hover,nav button[aria-current=page]{background:#cfd8dc}
 nav button[aria-current=page]{box-shadow:inset 4px 0 #116964;color:#115e59}
 .shade,.shade:hover{flex:1;min-width:0;background:transparent;padding:0}
 button:focus-visible{outline:2px solid #116964;outline-offset:-3px}
</style>
