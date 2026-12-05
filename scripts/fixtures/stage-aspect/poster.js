// A poster page (React) that declares a fixed aspect for the workbench's stage: 3:4, or `?aspect=`. While it runs,
// `window.__setAspect(next)` changes the declaration (null: none) and `window.__setClock(true)` adds a play bar.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit, usePlaybar, useStageAspect } from 'dialstudio';
import 'dialstudio/styles.css';

const params = new URLSearchParams(location.search);
window.__load = Math.random();
function Clock() {
  const time = usePlaybar({ duration: 2 });
  return React.createElement('output', { id: 'time' }, String(time));
}
function App() {
  const poster = useDialKit('Poster', { size: [40, 0, 100, 1] }, { id: 'poster' });
  const [aspect, setAspect] = React.useState(params.get('aspect') ?? '3:4');
  window.__setAspect = setAspect;
  useStageAspect(aspect);
  const [clock, setClock] = React.useState(false);
  window.__setClock = setClock;
  return React.createElement(
    React.Fragment,
    null,
    clock ? React.createElement(Clock) : null,
    React.createElement('output', { id: 'size' }, String(poster.size)),
    React.createElement(DialRoot, { defaultOpen: true, theme: 'light' }),
  );
}
createRoot(document.getElementById('app')).render(React.createElement(App));
