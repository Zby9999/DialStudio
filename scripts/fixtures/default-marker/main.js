// A Vite + React page for test-default-marker-browser.mjs, opened in the workbench.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialstudio';
import 'dialstudio/styles.css';
import { CONFIG } from './config.js';

function Card() {
  const v = useDialKit('Card', CONFIG, { id: 'card' });
  return React.createElement('output', { id: 'size' }, String(v.size));
}

createRoot(document.getElementById('app')).render(
  React.createElement(React.Fragment, null, React.createElement(Card), React.createElement(DialRoot, { defaultOpen: true, theme: 'light' })),
);
