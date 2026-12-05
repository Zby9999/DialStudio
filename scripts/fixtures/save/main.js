// A Vite + React page for test-save-browser.mjs, opened in the workbench. A change to card.js is taken as a hot
// update, as React Fast Refresh would: the Card component stays, and its hook runs again with the new config, so the
// page's store sees the new defaults without a reload.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot } from 'dialstudio';
import 'dialstudio/styles.css';
import * as first from './card.js';

let card = first;

function Card() {
  const values = card.useCard();
  return React.createElement('output', { id: 'size' }, String(values.size));
}

const root = createRoot(document.getElementById('app'));
const render = () => root.render(React.createElement(React.Fragment, null, React.createElement(Card), React.createElement(DialRoot, { defaultOpen: true, theme: 'light' })));
render();

// Which page load this is, and every hot update or reload the dev server asked for since.
window.__load = Math.random();
window.__hmr = [];
import.meta.hot?.on('vite:beforeUpdate', () => window.__hmr.push('update'));
import.meta.hot?.on('vite:beforeFullReload', () => window.__hmr.push('reload'));
import.meta.hot?.accept('./card.js', (next) => {
  if (!next) return;
  card = next;
  render();
});
