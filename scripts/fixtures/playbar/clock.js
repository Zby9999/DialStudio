// A page that renders by the play bar's time (React): the ball's position and #time follow it.
// Every render's time is logged, so the test can tell what the page drew in each frame.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit, usePlaybar } from 'dialstudio';
import 'dialstudio/styles.css';

window.__replays = 0;
window.__drawn = [];
function App() {
  const hero = useDialKit('Hero', { size: [40, 0, 100, 1], motion: { type: 'spring', visualDuration: 0.3, bounce: 0.2 } }, { id: 'hero' });
  const [duration, setDuration] = React.useState(2);
  window.__setDuration = setDuration;
  const time = usePlaybar({ duration, onReplay: () => { window.__replays++; } });
  React.useLayoutEffect(() => { window.__drawn.push(time); });
  return React.createElement(
    React.Fragment,
    null,
    React.createElement('output', { id: 'time' }, String(time)),
    React.createElement('output', { id: 'size' }, String(hero.size)),
    React.createElement('div', { id: 'ball', style: { transform: `translateX(${time * 100}px)` } }),
    React.createElement('button', { id: 'own' }, 'a button of the page'),
    React.createElement(DialRoot, { defaultOpen: true, theme: 'light' }),
  );
}
createRoot(document.getElementById('app')).render(React.createElement(App));

// Every key the page heard.
window.__keys = [];
window.addEventListener('keydown', (event) => window.__keys.push(event.code));
window.addEventListener('keyup', (event) => window.__keys.push(`up:${event.code}`));
