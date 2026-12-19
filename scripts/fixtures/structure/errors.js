// Declarations that break a rule of docs/adr/0003, one per `?case=`: each must fail in development, naming where.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'mallestudio';
import { createDialKit } from 'mallestudio/vanilla';

const which = new URLSearchParams(location.search).get('case');
const react = {
  'no-key': () => useDialKit('Hero', { size: [40, 0, 100] }),
  'no-label': () => useDialKit('', { size: [40, 0, 100] }, { id: 'broken' }),
  nested: () => useDialKit('Hero', { size: [40, 0, 100], layout: { gap: [8, 0, 32] } }, { id: 'broken' }),
  dot: () => useDialKit('Hero', { 'layout.gap': [8, 0, 32] }, { id: 'broken' }),
  // The XY pad was removed (#56): the old way of writing a position.
  pad: () => useDialKit('Hero', { offset: { type: 'pad', x: [0.5, 0, 1, 0.1] } }, { id: 'broken' }),
};
const vanilla = {
  'vanilla-pad': () => createDialKit('Card', { anchor: { type: 'pad' } }, { id: 'brokenCard' }),
  'vanilla-no-key': () => createDialKit('Card', { radius: [12, 0, 48] }),
  'vanilla-nested': () => createDialKit('Card', { radius: [12, 0, 48], shadow: { _collapsed: true, blur: [4, 0, 20] } }, { id: 'brokenCard' }),
  'vanilla-duplicate': () => {
    createDialKit('Card', { radius: [12, 0, 48] }, { id: 'brokenCard' });
    createDialKit('Card two', { opacity: [1, 0, 1] }, { id: 'brokenCard' });
  },
};

function Broken() {
  react[which]();
  return null;
}
function First() {
  useDialKit('Hero', { size: [40, 0, 100] }, { id: 'broken' });
  return null;
}
function Second() {
  // Another Subject under a key already taken.
  useDialKit('Backdrop', { blur: [4, 0, 20] }, { id: 'broken' });
  return null;
}

function Later() {
  // The clashing declaration mounts after the first one has registered.
  const [shown, setShown] = React.useState(false);
  React.useEffect(() => { setTimeout(() => setShown(true), 50); }, []);
  return shown ? React.createElement(Second) : null;
}

if (vanilla[which]) vanilla[which]();
else if (which === 'duplicate-later') {
  createRoot(document.getElementById('app')).render(React.createElement(React.Fragment, null, React.createElement(First), React.createElement(Later)));
} else {
  const children = which === 'duplicate' ? [React.createElement(First, { key: 1 }), React.createElement(Second, { key: 2 })] : [React.createElement(Broken, { key: 1 })];
  createRoot(document.getElementById('app')).render(React.createElement(React.Fragment, null, ...children, React.createElement(DialRoot, { key: 'root' })));
}
