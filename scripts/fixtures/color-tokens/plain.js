// A page without color variables on its root: the color control has only its own picker.
import { createDialKit, createDialRoot } from 'dialstudio/vanilla';
import 'dialstudio/vanilla/styles.css';
import { CONFIG } from './config.js';

const paint = createDialKit('Paint', CONFIG, { id: 'ppaint' });
paint.subscribe((v) => { document.getElementById('out').textContent = JSON.stringify({ tint: v.tint, accent: v.accent }); }, true);
createDialRoot({ defaultOpen: true, theme: 'light' });
