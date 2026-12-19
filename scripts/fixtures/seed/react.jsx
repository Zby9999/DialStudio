import React, { useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { useDialKit, useDialKitController } from 'mallestudio';

function Print() {
  const ink = useDialKitController('Ink', {
    pattern: { type: 'seed', default: 7 },
    size: [62, 0, 100, 1],
  }, { id: 'ink' });
  const paper = useDialKit('Paper', {
    palette: { type: 'seed' },
    gap: [32, 0, 100, 1],
  }, { id: 'paper' });
  useLayoutEffect(() => window.paint(ink.values, paper), [ink.values, paper]);
  return <button onClick={() => ink.setValues({ pattern: ink.values.pattern + 1, size: 52 })}>Next print</button>;
}

createRoot(document.querySelector('main')).render(<Print />);
