// A page that declares no aspect: the stage fills the stage area, as it always did.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialstudio';
import 'dialstudio/styles.css';

function App() {
  const poster = useDialKit('Poster', { size: [40, 0, 100, 1] }, { id: 'poster' });
  return React.createElement(
    React.Fragment,
    null,
    React.createElement('output', { id: 'size' }, String(poster.size)),
    React.createElement(DialRoot, { defaultOpen: true, theme: 'light' }),
  );
}
createRoot(document.getElementById('app')).render(React.createElement(App));
