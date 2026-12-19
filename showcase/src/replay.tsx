// Replay only (Ticket #24, #58): this page plays an enter animation it can't render at a given time, so it gives a
// replay callback and no duration. There is no play bar: the replay button is in the sidebar's title bar (the
// floating panel's when opened directly), and changing the 落下 Transition replays once by itself.
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { motion } from 'motion/react';
import { DialRoot, useDialKit, usePlaybarReplay } from 'mallestudio';
import 'mallestudio/styles.css';
import './showcase.css';
import { useKeptAppearance } from './use-appearance';

function ReplayOnly() {
  useKeptAppearance();
  const v = useDialKit('Drop', { size: [72, 24, 160, 1], fall: { type: 'spring', visualDuration: 0.6, bounce: 0.35 } }, { id: 'drop' });
  const [run, setRun] = useState(0);
  usePlaybarReplay(() => setRun((n) => n + 1));
  return (
    <div className="showcase">
      <header className="showcase-bar">
        <strong>Play bar (replay only)</strong>
        <code>run {run + 1}</code>
        <a className="showcase-link" href="/playbar.html">Scrub</a>
        <a className="showcase-link" href="/">Back to the showcase</a>
      </header>
      <main className="showcase-stage">
        <motion.figure
          key={run}
          className="showcase-card"
          style={{ width: v.size, height: v.size, borderRadius: 12, background: '#ff7a45' }}
          initial={{ y: -160, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={v.fall.type === 'easing' ? { duration: v.fall.duration, ease: v.fall.ease } : v.fall}
        />
      </main>
      <DialRoot position="top-right" />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReplayOnly />
  </StrictMode>,
);
