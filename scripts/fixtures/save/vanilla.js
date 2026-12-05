// The vanilla page: its module takes no hot update, so a change to it reloads the page.
import { createDialKit, createDialRoot } from 'dialstudio/vanilla';
import 'dialstudio/vanilla/styles.css';

const scene = createDialKit('Scene', {
  blur: [4, 0, 20, 1],
  tint: { type: 'color', default: '#336699' },
  fade: { type: 'easing', duration: 0.3, ease: [0.25, 0.1, 0.25, 1] },
  margin: { type: 'pair', of: { marginTop: 8, marginBottom: 24 }, range: [0, 40, 1] },
}, { id: 'scene' });
scene.subscribe((values) => { document.getElementById('app').textContent = String(values.blur); }, true);
createDialRoot({ defaultOpen: true, theme: 'light' });

window.__load = Math.random();
