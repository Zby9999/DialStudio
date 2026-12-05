// A Vite + React page for test-subject-bar-browser.mjs: three Subjects, two of whose labels start with
// the same letter, and a fourth, mounted later, whose label shares its first two letters with one of them.
// `window.__show(['title', ...])` changes which are mounted, as a route change would.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialstudio';
import 'dialstudio/styles.css';

function Title() {
  const v = useDialKit('Title', { fontSize: [32, 8, 96, 1] }, { id: 'title' });
  return React.createElement('output', { id: 'fontSize' }, String(v.fontSize));
}
function Tag() {
  const v = useDialKit('Tag', { tagGap: [4, 0, 24, 1] }, { id: 'tag' });
  return React.createElement('output', { id: 'tagGap' }, String(v.tagGap));
}
function Particles() {
  const v = useDialKit('particles', { count: [50, 0, 200, 1] }, { id: 'particles' });
  return React.createElement('output', { id: 'count' }, String(v.count));
}
function Tiles() {
  const v = useDialKit('Tiles', { columns: [3, 1, 8, 1] }, { id: 'tiles' });
  return React.createElement('output', { id: 'columns' }, String(v.columns));
}
const SUBJECTS = { title: Title, tag: Tag, particles: Particles, tiles: Tiles };

function App() {
  const [shown, setShown] = React.useState(['title', 'tag', 'particles']);
  window.__show = setShown;
  return React.createElement(
    React.Fragment,
    null,
    shown.map((key) => React.createElement(SUBJECTS[key], { key })),
    React.createElement(DialRoot, { defaultOpen: true, theme: 'light' }),
  );
}

createRoot(document.getElementById('app')).render(React.createElement(App));
