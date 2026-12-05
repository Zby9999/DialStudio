// A Vite + React page for test-undo-browser.mjs, opened in the workbench: two Subjects, so the one undo stack spans both.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialstudio';
import 'dialstudio/styles.css';

function App() {
  const hero = useDialKit('Title', {
    size: [40, 0, 100, 1],
    gap: [8, 0, 32, 1],
    title: { type: 'text', default: 'Hello' },
    visible: true,
    tint: { type: 'color', default: '#ff0000', tokens: ['--brand', '--ink'] },
  }, { id: 'hero' });
  const box = useDialKit('Box', {
    padding: { type: 'pair', of: { padLeft: 16, padRight: 16 }, range: [0, 64, 1], lock: 'locked' },
  }, { id: 'box' });
  return React.createElement('output', { id: 'out' }, JSON.stringify({ ...hero, ...box }));
}

createRoot(document.getElementById('app')).render(
  React.createElement(React.Fragment, null, React.createElement(App), React.createElement(DialRoot, { defaultOpen: true, theme: 'light' })),
);
