// A page with no color variables on its root (no showcase.css, which declares --sc-*): its color control falls back to
// the picker only (Ticket #23). Linked from tokens.html.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'mallestudio';
import 'mallestudio/styles.css';
import { useKeptAppearance } from './use-appearance';

function Bare() {
  useKeptAppearance();
  const v = useDialKit('No tokens', { fill: { type: 'color', default: '#e11d48' } }, { id: 'tokensBare' });
  return (
    <div style={{ padding: 16 }}>
      <p><strong>A page without color tokens</strong> · <a href="/tokens.html">Back to color tokens</a></p>
      <figure style={{ width: 120, height: 120, margin: 0, background: v.fill }} />
      <DialRoot position="top-right" />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Bare />
  </StrictMode>,
);
