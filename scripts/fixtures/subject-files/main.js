// A Vite + React page with one Subject, for test-subject-files-browser.mjs.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialstudio';
import 'dialstudio/styles.css';

function App() {
  const hero = useDialKit('Hero', { size: [40, 0, 100, 1] }, { id: 'hero' });
  return React.createElement(
    React.Fragment,
    null,
    React.createElement('output', { id: 'size' }, String(hero.size)),
    React.createElement(DialRoot, { defaultOpen: true, theme: 'light' }),
  );
}

createRoot(document.getElementById('app')).render(React.createElement(App));

// Which page load this is, and every hot update or reload the dev server asked for since.
window.__load = Math.random();
window.__hmr = [];
import.meta.hot?.on('vite:beforeUpdate', () => window.__hmr.push('update'));
import.meta.hot?.on('vite:beforeFullReload', () => window.__hmr.push('reload'));
