// A page that can't render by time, only start its animation over (React): the play bar only replays.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit, usePlaybarReplay } from 'dialstudio';
import 'dialstudio/styles.css';

window.__replays = 0;
function App() {
  useDialKit('Hero', { size: [40, 0, 100, 1] }, { id: 'hero' });
  const [runs, setRuns] = React.useState(0);
  usePlaybarReplay(() => { window.__replays++; setRuns((n) => n + 1); });
  return React.createElement(
    React.Fragment,
    null,
    React.createElement('output', { id: 'runs' }, String(runs)),
    React.createElement(DialRoot, { defaultOpen: true, theme: 'light' }),
  );
}
createRoot(document.getElementById('app')).render(React.createElement(App));
