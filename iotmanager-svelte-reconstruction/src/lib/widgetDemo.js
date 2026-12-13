// Explicitly synthetic data for standalone visual testing; no ESP or WebSocket access.
export function widgetDemo(){const layout=[],values={},charts={};const prefix='/demo/LOCAL/';const add=(id,w,value)=>{const topic=prefix+id;layout.push({topic,order:layout.length,...w});if(value!==undefined)values[id]=value;return topic;};
 add('temperature',{page:'01. Показания',widget:'anydata',descr:'Температура',after:'°C',color:[{level:0,value:'#3366ff'},{level:18,value:'#009933'},{level:30,value:'red'}]},23.5);
 add('humidity',{page:'01. Показания',widget:'anydata',descr:'Влажность',after:'%',color:'#88AADF'},64);
 add('voltage',{page:'01. Показания',widget:'anydata',descr:'Напряжение',after:'V'},12.6);
 add('toggle',{page:'02. Управление',widget:'toggle',descr:'Реле'},'0');
 add('button',{page:'02. Управление',widget:'btn',descr:'Команда',label:'Кнопка',send:'test'},'');
 add('select',{page:'02. Управление',widget:'select',descr:'Режим',options:['Выключен','Включен']},'0');
 add('range',{page:'03. Ползунки',widget:'range',descr:'Яркость',after:'%',min:0,max:100,k:0.0977,debounce:500},512);
 add('servo',{page:'03. Ползунки',widget:'range',descr:'Сервопривод',after:'°',min:0,max:180,k:1},90);
 add('text',{page:'04. Ввод',widget:'input',type:'text',descr:'Сообщение'},'Привет');
 add('number',{page:'04. Ввод',widget:'input',type:'number',descr:'Уставка'},22);
 add('date',{page:'04. Ввод',widget:'input',type:'date',descr:'Дата'},'2026-12-12');
 add('time',{page:'04. Ввод',widget:'input',type:'time',descr:'Время'},'12:30');
 add('progress',{page:'05. Индикаторы',widget:'progress-line',descr:'Прогресс',max:100},67);
 add('round',{page:'05. Индикаторы',widget:'progress-round',descr:'Нагрузка',max:100,semicircle:'1',color:'#45ccce',background:'#777'},43);
 add('tank',{page:'06. Диаграммы',widget:'fillgauge',descr:'Уровень воды',circleColor:'#00bcd4',waveColor:'#00bcd4'},73);
 add('pie',{page:'06. Диаграммы',widget:'pie',descr:'Состояния',labels:['Error','Success','Warning']},'[3,18,5]');
 for(let i=1;i<=8;i++){const bar=[3,4,8].includes(i),count=i===6?3:[5,7,8].includes(i)?2:1;const w={page:'0'+(i<=2?'7':i<=4?'8':'9')+'. Графики',widget:'chart',name:'chart'+i,descr:'График '+i,type:bar?'bar':'line',dateFormat:i===3?'DD.MM.YYYY':'HH:mm',pointRadius:[1,5,6].includes(i)?0:2,series:['Температура','Влажность','Давление'].slice(0,count)};const topic=add('chart'+i,w);charts[topic]=Array.from({length:24},(_,j)=>({x:Date.UTC(2026,11,12,0)/1000+j*(i===3?86400:3600),y1:Math.round((22+4*Math.sin(j/4))*10)/10,...(count>=2?{y2:Math.round(55+10*Math.cos(j/5))}:{}),...(count===3?{y3:100+Math.round(3*Math.sin(j/3))}:{})}));}
 return {layout,values,charts};}
