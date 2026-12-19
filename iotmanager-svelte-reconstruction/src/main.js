import App from './ConnectionRoot.svelte';
import Classic from './components/Classic.svelte';
import MqttShell from './components/MqttShell.svelte';
import WidgetDemo from './components/WidgetDemo.svelte';
import './style.css';
const query = new URLSearchParams(location.search);
const mqtt = import.meta.env.PROD && import.meta.env.IOTM_PWA ? MqttShell : Classic;
const Root = query.get('mode') === 'mqtt-classic' ? mqtt : new URLSearchParams(location.search).get('demo') === 'widgets' ? WidgetDemo : App;
new Root({target:document.getElementById('app')});
