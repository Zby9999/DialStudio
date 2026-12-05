// A Vite + React page for test-structure-browser.mjs: one Subject, declared flat, rendered in two places.
// Its Sections, labels and hints are data in dialstudio/works/default/hero.json (docs/adr/0003).
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialstudio';
import 'dialstudio/styles.css';

const HERO = { size: [40, 0, 100, 1], gap: [8, 0, 32, 1], tint: { type: 'color', default: '#ff0000' }, radius: [4, 0, 24, 1] };

function Readout({ id }) {
  // The same Subject declared the same way in a second place shares its values.
  const hero = useDialKit('Hero', HERO, { id: 'hero' });
  return React.createElement('output', { id }, `${hero.size} ${hero.gap} ${hero.tint} ${hero.radius}`);
}

function App() {
  return React.createElement(
    React.Fragment,
    null,
    React.createElement(Readout, { id: 'first' }),
    React.createElement(Readout, { id: 'second' }),
    React.createElement(DialRoot, { defaultOpen: true, theme: 'light' }),
  );
}

createRoot(document.getElementById('app')).render(React.createElement(App));

window.__load = Math.random();
window.__hmr = [];
import.meta.hot?.on('vite:beforeUpdate', () => window.__hmr.push('update'));
import.meta.hot?.on('vite:beforeFullReload', () => window.__hmr.push('reload'));
