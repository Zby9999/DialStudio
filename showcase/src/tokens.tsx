// Color tokens (Ticket #23): the page's root has color variables (tokens.html), and a color control offers them beside
// its picker. Its Subject shows the four states: `pick` offers the tokens and holds a color of its own (pick a token,
// or a new color, in its picker); `chosen` holds a token, kept as `var(--brand)`; `none` names no tokens in its
// config, so it has the picker only, as on a page without color variables (tokens-bare.html is such a page). "Switch brand color" changes --brand on the page: the
// chosen control and the card follow, the value stays the reference. Linked from the showcase's top bar.
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'mallestudio';
import 'mallestudio/styles.css';
import './showcase.css';
import { useKeptAppearance } from './use-appearance';

const BRANDS = ['#2563eb', '#10b981'];

function Tokens() {
  useKeptAppearance();
  const v = useDialKit('Swatches', {
    pick: { type: 'color', default: '#e11d48' },
    chosen: { type: 'color', default: 'var(--brand)' },
    none: { type: 'color', default: '#64748b', tokens: [] },
  }, { id: 'tokens' });
  const [brand, setBrand] = useState(0);
  const switchBrand = () => {
    const next = (brand + 1) % BRANDS.length;
    document.documentElement.style.setProperty('--brand', BRANDS[next]);
    setBrand(next);
  };
  return (
    <div className="showcase">
      <header className="showcase-bar">
        <strong>Color tokens</strong>
        <button type="button" className="showcase-link" onClick={switchBrand}>Switch brand color</button>
        <a className="showcase-link" href="/tokens-bare.html">A page without tokens</a>
        <a className="showcase-link" href="/">Back to the showcase</a>
      </header>
      <main className="showcase-stage">
        {(['pick', 'chosen', 'none'] as const).map((key) => (
          <figure key={key} className="showcase-card" style={{ width: 120, height: 120, background: v[key] }}>
            <figcaption><code>{key}</code> = <code>{v[key]}</code></figcaption>
          </figure>
        ))}
      </main>
      <DialRoot position="top-right" />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Tokens />
  </StrictMode>,
);
