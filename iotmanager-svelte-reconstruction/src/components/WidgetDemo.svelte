<script>
 import Dashboard from './Dashboard.svelte';import {widgetDemo} from '../lib/widgetDemo.js';
 const initial=widgetDemo();let layout=initial.layout,values=initial.values,charts=initial.charts,last='';
 function control(id,value){values={...values,[id]:value};last=`${id}: ${value}`;}
 function reset(){const d=widgetDemo();values=d.values;charts=d.charts;last='';}
</script>
<header><strong>IoTManager — лаборатория виджетов</strong><a href="/">Вернуться к Web Lab</a></header>
<main><div class="notice">Изолированный режим: все показания синтетические. Команды не отправляются контроллеру и не изменяют конфигурацию.<br>Последняя команда: {last||'—'} <button on:click={reset}>Сбросить демонстрацию</button></div><Dashboard {layout} {values} {charts} onControl={control}/></main>
