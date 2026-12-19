// Playback buttons in the sidebar, one per `?case=`: each must fail in development, pointing at the play bar.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'mallestudio';
import { createDialKit } from 'mallestudio/vanilla';

const which = new URLSearchParams(location.search).get('case');
const react = {
  key: () => useDialKit('Hero', { replay: { type: 'action' } }, { id: 'buttons' }),
  'code-label': () => useDialKit('Hero', { go: { type: 'action', label: 'Play / Pause' } }, { id: 'buttons' }),
  // Not playback: a word that only contains one, and a slider named play.
  fine: () => useDialKit('Hero', { display: { type: 'action' }, playSpeed: [1, 0, 2] }, { id: 'buttons' }),
  // The label is data: dialstudio/works/default/labelled.json calls the button 重播.
  'file-label': () => useDialKit('Hero', { go: { type: 'action' } }, { id: 'labelled' }),
};
const vanilla = {
  'vanilla-key': () => createDialKit('Card', { pause: { type: 'action' } }, { id: 'buttons' }),
};

function Declare() {
  react[which]();
  return null;
}
if (vanilla[which]) vanilla[which]();
else createRoot(document.getElementById('app')).render(React.createElement(React.Fragment, null, React.createElement(Declare), React.createElement(DialRoot)));
window.__ran = true;
