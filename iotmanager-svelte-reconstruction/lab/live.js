import '../src/style.css';
import SettingsLive from './SettingsLive.svelte';

new SettingsLive({target:document.body,props:{readerUrl:document.body.dataset.reader}});
