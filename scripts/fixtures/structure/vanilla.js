// The same with the vanilla adapter: one Subject, declared flat.
import { createDialKit, createDialRoot } from 'dialstudio/vanilla';
import 'dialstudio/vanilla/styles.css';

const card = createDialKit('Card', { radius: [12, 0, 48, 1], opacity: [1, 0, 1, 0.01] }, { id: 'card' });
card.subscribe((values) => { document.getElementById('app').textContent = `${values.radius} ${values.opacity}`; }, true);
createDialRoot({ defaultOpen: true, theme: 'light' });

window.__load = Math.random();
window.__hmr = [];
import.meta.hot?.on('vite:beforeUpdate', () => window.__hmr.push('update'));
import.meta.hot?.on('vite:beforeFullReload', () => window.__hmr.push('reload'));
