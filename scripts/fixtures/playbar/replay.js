// A page that can't render by time, only start its animation over (React): the play bar only replays, from a
// button in the sidebar's title bar, and a change in a Transition control replays once by itself (#58).
// `?none`: the same page with no replay, for "no button, no replay".
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit, usePlaybarReplay } from 'dialstudio';
import 'dialstudio/styles.css';

const replays = !new URLSearchParams(location.search).has('none');
window.__replays = 0;
function Replay({ onReplay }) {
  usePlaybarReplay(onReplay);
  return null;
}
function App() {
  useDialKit('Hero', { size: [40, 0, 100, 1], motion: { type: 'spring', visualDuration: 0.3, bounce: 0.2 } }, { id: 'hero' });
  useDialKit('Card', { gap: [8, 0, 40, 1] }, { id: 'card' });
  const [runs, setRuns] = React.useState(0);
  return React.createElement(
    React.Fragment,
    null,
    replays ? React.createElement(Replay, { onReplay: () => { window.__replays++; setRuns((n) => n + 1); } }) : null,
    React.createElement('output', { id: 'runs' }, String(runs)),
    React.createElement(DialRoot, { defaultOpen: true, theme: 'light' }),
  );
}
createRoot(document.getElementById('app')).render(React.createElement(App));
