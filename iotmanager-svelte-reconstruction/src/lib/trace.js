// Only transport metadata; never payloads, URLs, credentials or exception text.
const events=new Set(['esp_save_result','control_observation','control_result','esp_status','auth_ok','auth_fail','auth_required','ws_connect','ws_open','ws_error','ws_close','request_start','request_done','request_timeout','request_error','missing_frame','frame_error','command','frame','ping_timeout','mqtt_start','mqtt_connack','mqtt_suback','mqtt_ready','mqtt_error','mqtt_close','mqtt_send','mqtt_receive','http_start','http_done','http_error','tx_result']);
export function trace(event,fields={}){
 if(!import.meta.env?.DEV||!import.meta.env?.VITE_IOTM_TRACE||typeof location==='undefined'||!['localhost','127.0.0.1'].includes(location.hostname)||!events.has(event))return;
 const clean={event};for(const k of ['bytes','ms','seq','count','code','revision'])if(Number.isSafeInteger(fields[k])&&fields[k]>=0)clean[k]=fields[k];
 for(const k of ['cmd','header','kind'])if(typeof fields[k]==='string'&&/^[/]?[a-zA-Z0-9_-]{0,24}$/.test(fields[k]))clean[k]=fields[k];
 for(const k of ['session','txid'])if(typeof fields[k]==='string'&&/^[a-f0-9-]{36}$/.test(fields[k]))clean[k]=fields[k];
 try{fetch('/__iotm_trace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(clean),keepalive:true}).catch(()=>{})}catch{}
}
