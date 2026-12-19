// A 3:4 poster (Ticket #18): the page declares a fixed aspect with useStageAspect, so in the workbench the stage is
// 3:4, centred on the surround colour, whatever the window, the sidebar or a play bar leave for it. The poster is laid
// out in viewport units, so it scales with the stage. Opened directly, the page fills the window as any page does.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit, useStageAspect } from 'mallestudio';
import 'mallestudio/styles.css';
import './showcase.css';
import { useKeptAppearance } from './use-appearance';

function Poster() {
  useKeptAppearance();
  useStageAspect('3:4');
  const v = useDialKit('Poster', {
    background: '#f2542d',
    ink: '#1b1b1b',
    titleSize: [18, 8, 30, 0.5],
    margin: [7, 2, 16, 0.5],
  }, { id: 'poster' });
  return (
    <div
      style={{
        boxSizing: 'border-box',
        height: '100vh',
        padding: `${v.margin}vw`,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: v.background,
        color: v.ink,
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <a href="/" style={{ alignSelf: 'flex-start', color: 'inherit', fontSize: '2.4vw' }}>Back to the showcase</a>
      <h1 style={{ margin: 0, fontSize: `${v.titleSize}vw`, lineHeight: 0.9, letterSpacing: '-0.03em' }}>
        Dial
        <br />
        Studio
      </h1>
      <p style={{ margin: 0, fontSize: '3vw' }}>3:4 · the stage keeps the aspect the page declares</p>
      <DialRoot position="top-right" />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Poster />
  </StrictMode>,
);
