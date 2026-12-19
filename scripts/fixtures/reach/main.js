// A Vite + React page for test-reach-browser.mjs: two Subjects, one with a full Section (12 controls) and one whose
// Section starts collapsed, so its controls take two clicks.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'mallestudio';
import 'mallestudio/styles.css';

const twelve = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`size${i + 1}`, [i, 0, 20, 1]]));

function Grid() {
  useDialKit('Grid', { gap: [4, 0, 24, 1], ...twelve }, { id: 'grid' });
  return null;
}
function Lamp() {
  useDialKit('Lamp', { power: [1, 0, 2, 0.1], warmth: [0.5, 0, 1, 0.01] }, { id: 'lamp' });
  return null;
}

createRoot(document.getElementById('app')).render(
  React.createElement(React.Fragment, null, React.createElement(Grid), React.createElement(Lamp), React.createElement(DialRoot, { defaultOpen: true })),
);
