// Direct display is opt-in and takes a single private IPv4 address, never a URL.
export function localDashboardUrl(input){
 const host=String(input).trim();
 const parts=host.split('.');
 if(parts.length!==4||!parts.every(p=>/^(0|[1-9][0-9]{0,2})$/.test(p)&&Number(p)<=255))return null;
 const [a,b]=parts.map(Number);
 if(a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168))return 'ws://'+host+':81';
 return null;
}

export function targetFor(loc,espOnly=false){
 const local=['127.0.0.1','localhost','[::1]'].includes(loc.hostname);
 const mode=espOnly&&local?'esp-proxy':new URLSearchParams(loc.search).get('mode')||(local?'lab':'esp');
 const ws=loc.protocol==='https:'?'wss:':'ws:';
 if(mode==='mqtt'&&local)return {mode,readOnly:false,ws:'mqtt',http:''};
 if(mode==='lab')return {mode,readOnly:false,ws:`${ws}//${loc.host}/ws`,http:'/lab-fs'};
 if(mode==='esp-proxy'&&local)return {mode,readOnly:true,ws:`${ws}//${loc.host}/esp-ws`,http:'/esp-api'};
 if(mode==='esp'&&loc.protocol==='http:')return {mode,readOnly:true,ws:`ws://${loc.hostname}:81`,http:''};
 throw Error('Для ESP используйте HTTP или локальный режим esp-proxy.');
}
