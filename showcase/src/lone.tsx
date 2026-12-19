// A page with a single Subject: in the workbench the initials bar is not shown (Ticket #12), and the
// sidebar shows this Subject directly. Linked from the showcase's top bar; its link back returns to the
// page with several Subjects, so the bar comes and goes as the stage changes page.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'mallestudio';
import 'mallestudio/styles.css';
import './showcase.css';
import { useKeptAppearance } from './use-appearance';

function Lone() {
  useKeptAppearance();
  const v = useDialKit('Single', { size: [96, 24, 240, 1], radius: [12, 0, 48, 1] }, { id: 'lone' });
  return (
    <div className="showcase">
      <header className="showcase-bar">
        <strong>One Subject</strong>
        <a className="showcase-link" href="/">Back to the showcase</a>
      </header>
      <main className="showcase-stage">
        <figure className="showcase-card" style={{ width: v.size, height: v.size, borderRadius: v.radius }} />
      </main>
      <DialRoot position="top-right" />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Lone />
  </StrictMode>,
);
