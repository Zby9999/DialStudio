// A Vite + React page for test-pair-browser.mjs, opened in the workbench. The component reads each value of a pair by its own key.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialstudio';
import 'dialstudio/styles.css';
import { CONFIG } from './config.js';

function Box() {
  const v = useDialKit('Box', CONFIG, { id: 'box' });
  const out = { padLeft: v.padLeft, padRight: v.padRight, marginTop: v.marginTop, marginBottom: v.marginBottom, padding: v.padding, x: v.x, y: v.y };
  return React.createElement('output', { id: 'out' }, JSON.stringify(out));
}

createRoot(document.getElementById('app')).render(
  React.createElement(React.Fragment, null, React.createElement(Box), React.createElement(DialRoot, { defaultOpen: true, theme: 'light' })),
);
