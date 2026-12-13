<script>
 import {mqttControllerStatus} from '../lib/mqttControllerStatus.js';
 import Panel from './Panel.svelte';import SettingField from './SettingField.svelte';
 export let lab=true;export let info={};export let readOnly=false;export let issue='';$: mqttStatus=mqttControllerStatus(info,lab);export let settings={};export let networks={};export let busy=false;export let onSave=()=>{};export let onReboot=()=>{};
 let draft={};let last; $: if(settings!==last){last=settings;draft={...settings}}
 $: choices=[...new Set([draft.routerssid||'',...Object.values(networks||{}).filter(x=>typeof x==='string')])];
 const wifi=[['name','Название устройства'],['apssid','Точка доступа'],['appass','Пароль точки доступа','password'],['routerssid','Название wifi сети','select'],['routerpass','Пароль','password'],['serverip','Сервер обновления']];
 const mqtt=[['mqttServer','Название сервера'],['mqttPort','Порт','number'],['mqttPrefix','Префикс'],['mqttUser','Имя пользователя'],['mqttPass','Пароль','password']];
 function update(k,v){draft={...draft,[k]:v}}
 function save(fields){onSave(Object.fromEntries(fields.map(([k])=>[k,draft[k]??'']))) }
</script>
<div class="connection-grid"><Panel title="Wi-Fi контроллера">{#each wifi as [key,label,type]}<SettingField {label} type={type||'text'} value={draft[key]} {choices} disabled={busy||readOnly} onChange={v=>update(key,v)}/>{/each}<button class="original-button" disabled={busy||readOnly} on:click={()=>save(wifi)}>Сохранить</button></Panel><Panel title="MQTT контроллера"><div class="setting-row"><strong>Состояние подключения</strong><span class="mqtt-wait" class:mqtt-connected={mqttStatus.state==='online'} class:mqtt-failed={mqttStatus.state==='error'}>{mqttStatus.text}</span></div>{#each mqtt as [key,label,type]}<SettingField {label} type={type||'text'} value={draft[key]} disabled={busy||readOnly} onChange={v=>update(key,v)}/>{/each}<button class="original-button" disabled={busy||readOnly} on:click={()=>save(mqtt)}>Сохранить</button></Panel></div>
{#if issue}<p class="hint">{issue}</p>{/if}<Panel><button class="original-button" disabled={busy||readOnly} on:click={onReboot}>Перезагрузить устройство</button><p class="hint">{lab?'Web Lab: параметры контроллера сохраняются локально, но его сетевые соединения не моделируются. Настройки веб-приложения находятся в отдельной панели выше. Используйте только тестовые пароли.':'ESP: испытательный режим только для чтения. Список Wi-Fi не сканируется.'}</p></Panel>
