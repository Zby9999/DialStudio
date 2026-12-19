// The play bar as a clock (Ticket #24): this page renders at the time the bar gives it, so the bar plays, pauses,
// replays, scrubs (drag or click the track) and steps frames (Space, ← →). Linked from the showcase's top bar.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit, usePlaybar } from 'mallestudio';
import 'mallestudio/styles.css';
import './showcase.css';
import { useKeptAppearance } from './use-appearance';

function Clock() {
  useKeptAppearance();
  const v = useDialKit('Orbit', { size: [48, 16, 120, 1], distance: [160, 40, 320, 1], turns: [1, 0.25, 4, 0.25] }, { id: 'orbit' });
  const time = usePlaybar({ duration: 3 });
  const angle = (time / 3) * v.turns * Math.PI * 2;
  return (
    <div className="showcase">
      <header className="showcase-bar">
        <strong>Play bar (scrub)</strong>
        <code>{time.toFixed(2)}s</code>
        <a className="showcase-link" href="/replay.html">Replay only</a>
        <a className="showcase-link" href="/">Back to the showcase</a>
      </header>
      <main className="showcase-stage">
        <figure
          className="showcase-card"
          style={{
            width: v.size,
            height: v.size,
            borderRadius: '50%',
            background: '#4f7cff',
            transform: `translate(${Math.cos(angle) * v.distance}px, ${Math.sin(angle) * v.distance * 0.4}px)`,
          }}
        />
      </main>
      <DialRoot position="top-right" />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Clock />
  </StrictMode>,
);
