const decoder=new TextDecoder('utf-8',{fatal:true});
// Only allow protocol metadata in errors; never include the contents of a frame.
export function protocolError(detail){const e=Error(detail);e.diagnostic=detail;return e}
export function decodeFrame(buffer){
 const data=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);
 if(data.length<12)throw protocolError('Короткий пакет: '+data.length+' Б');
 let prefix;try{prefix=decoder.decode(data.slice(0,12))}catch{throw protocolError('Заголовок не UTF-8')}
 if(!/^[a-zA-Z0-9_]{6}\|\d{4}\|$/.test(prefix))throw protocolError('Некорректный заголовок пакета ('+data.length+' Б)');
 const header=prefix.slice(0,6),offset=Number(prefix.slice(7,11)),label=header+' ('+data.length+' Б)';
 if(offset<12||offset>data.length)throw protocolError('Некорректное смещение: '+label);
 let text,metadataText;try{text=decoder.decode(data.slice(offset));metadataText=decoder.decode(data.slice(12,offset))}catch{throw protocolError('Невалидный UTF-8: '+label)}
 let metadata=null;if(metadataText){try{metadata=JSON.parse(metadataText)}catch{throw protocolError('Невалидный JSON метаданных: '+label)}}
 let payload;try{payload=['scenar','corelg','charta'].includes(header)?text:JSON.parse(text)}catch{throw protocolError('Невалидный JSON: '+label)}
 return {header,data:payload,metadata};
}
export function message(cmd,value){return cmd+'|'+(value===undefined?'':typeof value==='string'?value:JSON.stringify(value))}
