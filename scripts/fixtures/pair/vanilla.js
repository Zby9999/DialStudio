// The same Subject on the vanilla adapter, opened directly: the floating panel is the vanilla renderer.
import { createDialKit, createDialRoot } from 'dialstudio/vanilla';
import 'dialstudio/vanilla/styles.css';
import { CONFIG } from './config.js';

const box = createDialKit('Box', CONFIG, { id: 'vbox' });
box.subscribe((v) => {
  const out = { padLeft: v.padLeft, padRight: v.padRight, marginTop: v.marginTop, marginBottom: v.marginBottom, padding: v.padding, x: v.x, y: v.y };
  document.getElementById('out').textContent = JSON.stringify(out);
}, true);
createDialRoot({ defaultOpen: true, theme: 'light' });
