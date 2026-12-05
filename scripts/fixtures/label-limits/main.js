// Labels over their limits (Ticket #11), for test-label-limits-browser.mjs. The Subject label of poster is in the
// code; hero's labels and Section are in hero.json, written by hand past the command line; an option label of
// hero.shape is in the code. Each one is over its limit, so the page reports it in development.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialstudio';
import 'dialstudio/styles.css';

function App() {
  const hero = useDialKit('主视觉', {
    angle: [10, 0, 90, 1],
    shape: { type: 'select', options: [{ value: 'a', label: '圆形' }, { value: 'b', label: '带圆角的长方形卡片' }], default: 'a' },
    shuffle: { type: 'action' },
    visible: true,
    tint: '#ff0000',
    title: { type: 'text', default: 'Hi' },
  }, { id: 'hero' });
  const poster = useDialKit('首页海报的大标题区域', { size: [40, 0, 100, 1] }, { id: 'poster' });
  return React.createElement(
    React.Fragment,
    null,
    React.createElement('output', { id: 'values' }, `${hero.angle} ${poster.size}`),
    React.createElement(DialRoot, { defaultOpen: true, theme: 'light' }),
  );
}

createRoot(document.getElementById('app')).render(React.createElement(App));
