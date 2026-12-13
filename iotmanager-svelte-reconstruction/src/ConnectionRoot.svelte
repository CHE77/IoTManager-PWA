<script>
 import App from './App.svelte';
 import {onMount} from 'svelte';
 const espOnly=import.meta.env.VITE_IOTM_ESP_ONLY==='1';
 let gate=espOnly?'waiting':'ready';
 onMount(()=>{if(!espOnly)return;if(!navigator.locks){gate='ready';return}let release,active=true;navigator.locks.request('iotmanager-esp-test',{ifAvailable:true},async lock=>{if(!active)return;if(!lock){gate='blocked';return}gate='ready';await new Promise(r=>release=r)}).catch(()=>{if(active)gate='blocked'});const hide=()=>{active=false;release?.()};window.addEventListener('pagehide',hide);return()=>{window.removeEventListener('pagehide',hide);hide()}});
 import {readProfiles,defaultProfile} from './lib/connectionProfiles.js';
 let profile=readProfiles(localStorage)[0]||defaultProfile,password='',epoch=0;
 function switchMode(next,p,secret){profile=p;password=secret;const url=new URL(location.href);if(next==='lab')url.searchParams.delete('mode');else url.searchParams.set('mode',next);url.hash='/connection';history.replaceState(null,'',url);epoch++}
</script>
{#if gate==='ready'}{#key epoch}<App initialProfile={profile} initialPassword={password} onSwitch={switchMode}/>{/key}{:else}<main><p>{gate==='blocked'?'Уже открыта вкладка испытания ESP. Закройте её и обновите эту страницу.':'Проверка единственного подключения ESP…'}</p></main>{/if}
