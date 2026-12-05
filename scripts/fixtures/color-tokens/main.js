// A Vite + React page for test-color-tokens-browser.mjs, opened in the workbench. The component uses each color as it gets it.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialstudio';
import 'dialstudio/styles.css';
import { CONFIG } from './config.js';

function Box() {
  const v = useDialKit('Paint', CONFIG, { id: 'paint' });
  return React.createElement(React.Fragment, null,
    React.createElement('div', { id: 'box', style: { width: 40, height: 40, background: v.tint, color: v.accent } }),
    React.createElement('output', { id: 'out' }, JSON.stringify({ tint: v.tint, accent: v.accent })));
}

createRoot(document.getElementById('app')).render(
  React.createElement(React.Fragment, null, React.createElement(Box), React.createElement(DialRoot, { defaultOpen: true, theme: 'light' })),
);
