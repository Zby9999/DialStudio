// A Vite + React page for test-production-browser.mjs: the Subject every host fixture declares
// (scripts/lib/host-checks.mjs), its floating panel, and a play bar clock, built with `vite build`.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit, usePlaybar } from 'dialstudio';
import 'dialstudio/styles.css';

function App() {
  const hero = useDialKit('Hero', { size: [40, 0, 100, 1], gap: [8, 0, 32, 1] }, { id: 'hero' });
  const time = usePlaybar({ duration: 2 });
  return React.createElement(
    React.Fragment,
    null,
    React.createElement('output', { id: 'size' }, String(hero.size)),
    React.createElement('output', { id: 'gap' }, String(hero.gap)),
    React.createElement('output', { id: 'time' }, String(time)),
    React.createElement(DialRoot, { defaultOpen: true, theme: 'light' }),
  );
}

createRoot(document.getElementById('app')).render(React.createElement(App));
