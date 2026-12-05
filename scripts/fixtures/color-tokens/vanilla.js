// The same Subject on the vanilla adapter, opened directly: the floating panel is the vanilla renderer.
import { createDialKit, createDialRoot } from 'dialstudio/vanilla';
import 'dialstudio/vanilla/styles.css';
import { CONFIG } from './config.js';

const paint = createDialKit('Paint', CONFIG, { id: 'vpaint' });
paint.subscribe((v) => {
  const box = document.getElementById('box');
  box.style.background = v.tint;
  box.style.color = v.accent;
  document.getElementById('out').textContent = JSON.stringify({ tint: v.tint, accent: v.accent });
}, true);
createDialRoot({ defaultOpen: true, theme: 'light' });
