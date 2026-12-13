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
