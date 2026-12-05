// The same Subject on the vanilla adapter, opened directly: the floating panel is the vanilla renderer.
import { createDialKit, createDialRoot } from 'dialstudio/vanilla';
import 'dialstudio/vanilla/styles.css';
import { CONFIG } from './config.js';

const card = createDialKit('Card', CONFIG, { id: 'vcard' });
card.subscribe((values) => { document.getElementById('size').textContent = String(values.size); }, true);
createDialRoot({ defaultOpen: true, theme: 'light' });
