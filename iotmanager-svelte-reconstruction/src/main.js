import App from './ConnectionRoot.svelte';
import Classic from './components/Classic.svelte';
import WidgetDemo from './components/WidgetDemo.svelte';
import './style.css';
const query = new URLSearchParams(location.search);
const Root = query.get('mode') === 'mqtt-classic' ? Classic : new URLSearchParams(location.search).get('demo') === 'widgets' ? WidgetDemo : App;
new Root({target:document.getElementById('app')});
