// The play bar with replay only (Ticket #24): this page runs a CSS animation it can't render at a given time, so
// it gives the bar a replay callback and no duration; the bar shows a replay button and no progress.
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit, usePlaybarReplay } from 'dialstudio';
import 'dialstudio/styles.css';
import './showcase.css';
import { useKeptAppearance } from './use-appearance';

function ReplayOnly() {
  useKeptAppearance();
  const v = useDialKit('Drop', { size: [72, 24, 160, 1], duration: [0.8, 0.2, 3, 0.1] }, { id: 'drop' });
  const [run, setRun] = useState(0);
  usePlaybarReplay(() => setRun((n) => n + 1));
  return (
    <div className="showcase">
      <header className="showcase-bar">
        <strong>播放条（只有重播）</strong>
        <code>第 {run + 1} 次</code>
        <a className="showcase-link" href="/playbar.html">可拖动</a>
        <a className="showcase-link" href="/">回到组件展示</a>
      </header>
      <main className="showcase-stage">
        <style>{'@keyframes showcase-drop { from { transform: translateY(-160px); opacity: 0; } to { transform: none; opacity: 1; } }'}</style>
        <figure
          key={run}
          className="showcase-card"
          style={{ width: v.size, height: v.size, borderRadius: 12, background: '#ff7a45', animation: `showcase-drop ${v.duration}s cubic-bezier(0.3, 1.4, 0.5, 1) both` }}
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
