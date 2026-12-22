import {digest} from './mqttChunks.js';

const messages={
 valid:'ESP принял синтаксис и привязки. Сценарий не запускался.',
 conflict:'Файлы на ESP изменились. Сверьте черновик с ESP.',
 storage:'ESP не смог подтвердить версию файлов. Проверка заблокирована.',
 blocked:'Проверка сейчас недоступна на ESP.',
 size:'Проверка на ESP поддерживает до 8192 байт.',
 mismatch:'Полученный текст не совпал с отправленным.',
 encoding:'Некорректная кодировка UTF-8.',
 resources:'На ESP недостаточно ресурсов для проверки.',
 limit:'Превышено ограничение парсера ESP.',
 missing:'Элемент не найден на ESP.',
 ambiguous:'ID элемента неоднозначен.',
 remote:'Сетевой элемент не поддерживается.',
 reserved:'Зарезервированное имя.',
 command:'Команда не поддерживается для этого модуля.',
 arity:'Неверное количество аргументов.',
 argument:'Недопустимое значение аргумента.',
 assignment:'Сюда нельзя записать значение.',
 changed:'Состав элементов на ESP изменился. Обновите конфигурацию.',
 if:'Ожидается if.',
 then:'После условия ожидается then.',
 method:'После точки ожидается имя команды.',
 open:'Ожидается открывающая скобка (.',
 close:'Ожидается закрывающая скобка ).',
 separator:'Ожидается запятая или закрывающая скобка.',
 block:'Не закрыт блок. Добавьте }.',
 number:'Некорректное число.',
 quote:'Не закрыта строка в кавычках.',
 syntax:'Неожиданное выражение.'
};

export function previewResult(raw,id,lines){
 if(typeof raw!=='string'||raw.length>63)return null;
 const match=/^\/scncheck\|([0-9a-f]{16})\|([a-z]+)\|(0|[1-9]\d{0,3})$/.exec(raw);
 if(!match||match[1]!==id||!Object.hasOwn(messages,match[2]))return null;
 const code=match[2],line=Number(match[3]);
 if(line>lines||line&&['valid','storage','conflict','blocked','mismatch','size'].includes(code))return null;
 return {ok:code==='valid',message:messages[code],line};
}

// Keep the source tied to the exact authenticated socket and its raw
// config frame. No arbitrary transport command or automatic retry.
export function draftChecker(transport,ws,configHash,file){
 const ready=()=>!transport.closed&&transport.socket===ws&&ws.readyState===1&&
  transport.authSocket===ws&&!transport.authWait&&!transport.configRead&&!transport.pending;
 return async (text,current)=>{
  if(!ready()||!current())throw Error('Обновите соединение и прочитайте исходник заново.');
  const bytes=new TextEncoder().encode(text);
  if(!bytes.length||bytes.length>8192)throw Error(messages.size);
  const [source,target]=await Promise.all([file.arrayBuffer().then(digest),digest(bytes)]);
  const id=Array.from(crypto.getRandomValues(new Uint8Array(8)),v=>v.toString(16).padStart(2,'0')).join('');
  if(!ready()||!current())throw Error('Сеанс или черновик изменился.');
  return new Promise((resolve,reject)=>{
   const pending={cmd:'/scncheck',started:Date.now(),expected:new Set(),resolve,reject,
    previewId:id,lines:text.split(/\r\n?|\n/).length};
   pending.timer=setTimeout(()=>{
    if(transport.pending===pending)transport.rejectPending(Error('Нет ответа ESP на проверку.'));
   },transport.requestTimeout);
   transport.pending=pending;
   try{ws.send(['/scncheck',id,configHash,source,target,text].join('|'))}
   catch{transport.rejectPending(Error('Не удалось передать текст на ESP.'))}
  });
 };
}
