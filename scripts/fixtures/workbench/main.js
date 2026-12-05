// A Vite + React page with one Subject, for test-workbench-browser.mjs. Next to it in index.html:
// an element sized by the viewport, a fixed-position element and a width breakpoint.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialstudio';
import 'dialstudio/styles.css';

function App() {
  const hero = useDialKit('Hero', { size: [40, 0, 100, 1] }, { id: 'hero', shortcuts: { size: { key: 's' } } });
  return React.createElement(
    React.Fragment,
    null,
    React.createElement('output', { id: 'size' }, String(hero.size)),
    React.createElement('div', { id: 'box', style: { width: hero.size * 4 } }),
    React.createElement(DialRoot, { defaultOpen: true, theme: 'light' }),
  );
}

createRoot(document.getElementById('app')).render(React.createElement(App));

// Which page load this is, and every key the page heard (with whether a person pressed it).
window.__load = Math.random();
window.__keys = [];
for (const type of ['keydown', 'keyup']) {
  window.addEventListener(type, (event) => window.__keys.push({ type, key: event.key, trusted: event.isTrusted }));
}
