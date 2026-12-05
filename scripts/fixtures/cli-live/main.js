// A Vite + React page with one Subject of two sliders, for test-cli-browser.mjs.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialstudio';
import 'dialstudio/styles.css';

function App() {
  const hero = useDialKit('Hero', { size: [40, 0, 100, 1], gap: [8, 0, 32, 1] }, { id: 'hero' });
  return React.createElement(
    React.Fragment,
    null,
    React.createElement('output', { id: 'size' }, String(hero.size)),
    React.createElement('output', { id: 'gap' }, String(hero.gap)),
    React.createElement(DialRoot, { defaultOpen: true, theme: 'light' }),
  );
}

createRoot(document.getElementById('app')).render(React.createElement(App));

window.__load = Math.random();
window.__hmr = [];
import.meta.hot?.on('vite:beforeUpdate', () => window.__hmr.push('update'));
import.meta.hot?.on('vite:beforeFullReload', () => window.__hmr.push('reload'));
