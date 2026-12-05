// Every control Dialstudio has, rendered by the real components, for tuning the look in the workbench. Open it
// through the workbench (/__dialstudio): the controls are in the sidebar, the stage shows what they drive, the
// timeline dock sits at the bottom of the stage. Opened directly, the page draws its own floating panel instead.
//
// The page is also the example of how to group (#65, GLOSSARY.md): each Subject is one thing on the stage (the card,
// its caption, the tile grid, the backdrop behind them), and each of its Sections is one direction of tuning that
// thing. Every control acts on its own Subject's thing and nothing else; `data-thing` marks each one, and
// scripts/test-showcase-browser.mjs holds the page to it. Sections, labels and hints are data, not code
// (docs/adr/0003): see "structure" in showcase/dialstudio/works/default/*.json, written with the dialstudio command.
import { StrictMode, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ButtonGroup,
  DialRoot,
  DialStore,
  DialTimeline,
  useDialKit,
  useDialTimeline,
  type SubjectConfig,
  type DialTheme,
  type DialValue,
  type TimelineConfig,
  type TransitionConfig,
} from 'dialstudio';
import 'dialstudio/styles.css';
import './showcase.css';
import { hostDocument, useShowcaseTheme } from './theme';
import { useAppearanceSubject } from './use-appearance';

const IMAGES = [
  { value: '/images/dunes.svg', label: 'Dunes' },
  { value: '/images/lagoon.svg', label: 'Lagoon' },
  { value: '/images/ember.svg', label: 'Ember' },
];

// Card: the figure in the middle of the stage. Its size and shape; where it sits (a position pair whose two values
// have ranges of their own, negative allowed, #56, and its rotation); its look (a lone button among the controls
// flips it); its shadow (a Section that starts collapsed); its motion (both forms of spring and an easing curve).
const cardConfig = {
  size: [64, 16, 160, 1],
  radius: [12, 0, 48],
  shape: {
    type: 'select',
    options: [
      { value: 'square', label: '方形' },
      { value: 'circle', label: '圆形' },
      { value: 'pill', label: '胶囊' },
    ],
    default: 'square',
  },
  rotate: [0, -180, 180, 1],
  position: { type: 'pair', of: { x: [0, -60, 60, 1], y: [0, -30, 30, 1] } },
  opacity: 0.9,
  visible: true,
  outline: false,
  edge: '#7c8aa5',
  surface: 'oklch(0.32 0.02 255)',
  cover: { type: 'image', options: IMAGES },
  shadowBlur: [16, 0, 64],
  spread: [0, -16, 16, 1],
  shadowTint: '#000000',
  move: { type: 'spring', visualDuration: 0.4, bounce: 0.25 },
  settle: { type: 'spring', stiffness: 220, damping: 22, mass: 1 },
  fade: { type: 'easing', duration: 0.3, ease: [0.25, 0.1, 0.25, 1] },
  flip: { type: 'action' },
} satisfies SubjectConfig;

// Caption: the text under the card, a thing of its own: moving, turning or fading the card leaves it be. Its words (one text with a placeholder) and its type.
const captionConfig = {
  title: 'Compact Slate',
  note: { type: 'text', default: '', placeholder: 'Add a note…' },
  color: '#7c8aa5',
  fontSize: [15, 11, 28, 1],
  weight: {
    type: 'select',
    options: [
      { value: '400', label: '常规' },
      { value: '500', label: '中等' },
      { value: '600', label: '半粗' },
      { value: '700', label: '粗体' },
    ],
    default: '600',
  },
  upper: false,
} satisfies SubjectConfig;

// Grid: the tiles under the card. Its layout (the column and row gaps are a pair with no lock), its padding (left
// and right unlocked, top and bottom locked: drag either and both move), its tiles, and a Section of consecutive
// buttons, which stack into a button group.
const gridConfig = {
  columns: [3, 1, 6, 1],
  rows: [2, 1, 4, 1],
  gaps: { type: 'pair', of: { colGap: 12, rowGap: 12 }, range: [0, 32, 1] },
  sides: { type: 'pair', of: { padL: 16, padR: 16 }, range: [0, 48, 1], lock: 'unlocked' },
  ends: { type: 'pair', of: { padT: 16, padB: 16 }, range: [0, 48, 1], lock: 'locked' },
  tile: [56, 24, 96, 1],
  tileColor: '#7c8aa5',
  tileRadius: [12, 0, 48, 1],
  fade: [0.15, 0, 0.25],
  shuffle: { type: 'action' },
  invert: { type: 'action' },
  randomize: { type: 'action' },
  restore: { type: 'action' },
} satisfies SubjectConfig;

// Backdrop: the dot pattern behind everything on the stage. Archived (#13): `"archived": true` in its file keeps it
// out of the initials bar and the sidebar, yet its values still draw the dots. `dialstudio restore backdrop` brings
// it back and `dialstudio archive <subject>` archives another; the sidebar has no button for either (#77).
const backdropConfig = {
  dot: [1, 0, 4, 0.5],
  spacing: [20, 8, 48, 1],
} satisfies SubjectConfig;

// The stage's "Off defaults" puts the card, the caption and the grid off their defaults at once, so every kind of
// control shows how it marks its default (#14): a slider's dot, every other control's reset button.
const OFF_DEFAULTS: Record<string, Record<string, DialValue>> = {
  card: {
    size: 88,
    radius: 24,
    shape: 'pill',
    rotate: -6,
    x: 30,
    y: -12,
    opacity: 0.75,
    outline: true,
    edge: '#d9534f',
    surface: 'oklch(0.45 0.08 30)',
    cover: IMAGES[1].value,
    shadowBlur: 36,
    move: { type: 'spring', visualDuration: 0.6, bounce: 0.5 },
    settle: { type: 'spring', stiffness: 120, damping: 12, mass: 1 },
    fade: { type: 'easing', duration: 0.6, ease: [0.4, 0, 0.2, 1] },
  },
  caption: { title: 'Changed', note: 'Off its default', color: '#d9534f', fontSize: 18, weight: '400', upper: true },
  grid: { columns: 4, colGap: 4, rowGap: 20, padL: 4, padR: 28, padT: 24, padB: 24, tileColor: '#d9534f', tileRadius: 4 },
};

const timelineConfig = {
  card: {
    at: 0.2,
    duration: 0.8,
    from: { y: 24, scale: 0.92, opacity: 0 },
    to: { y: 0, scale: 1, opacity: 1 },
    transition: { type: 'spring', bounce: 0.2 },
  },
  caption: {
    at: 0.7,
    duration: 0.6,
    from: { opacity: 0, x: -12 },
    to: { opacity: 1, x: 0 },
    transition: { type: 'easing', duration: 0.6, ease: [0.25, 0.1, 0.25, 1] },
  },
  pulse: { at: 1.6, duration: 0.8 },
} satisfies TimelineConfig;

const STILL = new URLSearchParams(window.location.search).has('still');

const THEMES: Array<{ value: DialTheme; label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

/** A transition control's value as a CSS transition for one property. A spring's time form gives its duration and
 * an overshoot as strong as its bounce; its physics form settles in about four time constants (8 m / c). */
function cssTransition(property: string, t: TransitionConfig): string {
  if (t.type === 'easing') {
    const ease = Array.isArray(t.ease) ? `cubic-bezier(${t.ease.join(', ')})` : 'ease';
    return `${property} ${t.duration}s ${ease}`;
  }
  if (t.visualDuration !== undefined) {
    return `${property} ${t.visualDuration}s cubic-bezier(0.34, ${1 + (t.bounce ?? 0) * 1.5}, 0.64, 1)`;
  }
  const seconds = (8 * (t.mass ?? 1)) / Math.max(t.damping ?? 10, 1);
  return `${property} ${seconds.toFixed(2)}s cubic-bezier(0.22, 1, 0.36, 1)`;
}

/** The most tiles the grid draws (6 columns by 4 rows), and their opacity steps in their first order. */
const MAX_TILES = 24;
const TILE_ORDER = () => Array.from({ length: MAX_TILES }, (_, i) => i % 4);

function Showcase() {
  const [theme, setTheme] = useShowcaseTheme();
  const [log, setLog] = useState('—');
  const [flipped, setFlipped] = useState(false);
  const [order, setOrder] = useState<number[] | null>(null);
  const inWorkbench = hostDocument() !== null;

  const c = useDialKit('Card', cardConfig, {
    id: 'card',
    onAction: (path) => {
      setFlipped((f) => !f);
      setLog(path);
    },
  });
  const cap = useDialKit('Caption', captionConfig, { id: 'caption' });
  const g = useDialKit('Grid', gridConfig, {
    id: 'grid',
    onAction: (path) => {
      setLog(path);
      if (path === 'shuffle') setOrder((o) => [...(o ?? TILE_ORDER())].sort(() => Math.random() - 0.5));
      if (path === 'invert') setOrder((o) => (o ?? TILE_ORDER()).map((n) => 3 - n));
      if (path === 'randomize') setOrder(Array.from({ length: MAX_TILES }, () => Math.floor(Math.random() * 4)));
      if (path === 'restore') setOrder(null);
    },
  });
  const bd = useDialKit('Backdrop', backdropConfig, { id: 'backdrop' });
  // `?still` keeps the timeline paused at 0, so screenshots of the page are repeatable.
  const t = useDialTimeline('Intro', timelineConfig, { id: 'intro', loop: true, autoplay: !STILL });
  // Last, so its initials button is last: the workbench's own look (#50).
  useAppearanceSubject();

  const card = t.card.current;
  const radius = c.shape === 'circle' ? '50%' : c.shape === 'pill' ? '999px' : `${c.radius}px`;
  const tiles = order ?? TILE_ORDER();
  const backdrop: CSSProperties = {
    backgroundImage: `radial-gradient(var(--sc-line) ${bd.dot}px, transparent ${bd.dot}px)`,
    backgroundSize: `${bd.spacing}px ${bd.spacing}px`,
  };

  return (
    <div className="showcase" data-theme={theme}>
      <header className="showcase-bar">
        <strong>Dialstudio showcase</strong>
        <div className="showcase-themes" role="radiogroup" aria-label="Theme">
          {THEMES.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={theme === option.value}
              className="showcase-theme"
              onClick={() => setTheme(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <a className="showcase-link" href="/lone.html">One Subject only</a>
        <a className="showcase-link" href="/playbar.html">Play bar: scrub</a>
        <a className="showcase-link" href="/replay.html">Play bar: replay only</a>
        <a className="showcase-link" href="/tokens.html">Color tokens</a>
        <a className="showcase-link" href="/poster.html">Poster (3:4)</a>
        {!inWorkbench && (
          <a className="showcase-link" href="/__dialstudio">Open in the workbench</a>
        )}
      </header>

      <main className="showcase-stage" data-thing="backdrop" style={backdrop}>
        <div className="showcase-hero">
          <figure
            className="showcase-card"
            data-thing="card"
            style={{
              opacity: (c.visible ? c.opacity : 0) * card.opacity,
              transform: `translate(${c.x}px, ${-c.y + card.y}px) rotate(${c.rotate}deg) scale(${card.scale}) scaleX(${flipped ? -1 : 1})`,
              borderRadius: radius,
              outline: c.outline ? `2px solid ${c.edge}` : 'none',
              background: c.surface,
              boxShadow: `0 ${c.shadowBlur / 3}px ${c.shadowBlur}px ${c.spread}px ${c.shadowTint}55`,
              width: c.size * 3,
              transition: [
                cssTransition('transform', c.move),
                cssTransition('width', c.settle),
                cssTransition('border-radius', c.settle),
                cssTransition('opacity', c.fade),
              ].join(', '),
            }}
          >
            {c.cover && <img src={c.cover} alt="" style={{ borderRadius: `calc(${radius} - 4px)` }} />}
          </figure>
          <p
            className="showcase-caption"
            data-thing="caption"
            style={{
              color: cap.color,
              fontSize: cap.fontSize,
              fontWeight: Number(cap.weight),
              textTransform: cap.upper ? 'uppercase' : 'none',
              opacity: t.caption.current.opacity,
              transform: `translateX(${t.caption.current.x}px)`,
            }}
          >
            {cap.title}
            {cap.note && <small>{cap.note}</small>}
          </p>
        </div>

        <section
          className="showcase-grid"
          data-thing="grid"
          style={{
            columnGap: g.colGap,
            rowGap: g.rowGap,
            gridTemplateColumns: `repeat(${g.columns}, ${g.tile}px)`,
            padding: `${g.padT}px ${g.padR}px ${g.padB}px ${g.padL}px`,
          }}
        >
          {Array.from({ length: g.columns * g.rows }, (_, i) => (
            <span key={i} style={{ background: g.tileColor, borderRadius: g.tileRadius, opacity: 0.4 + (tiles[i] ?? 0) * g.fade }} />
          ))}
        </section>

        <aside className="showcase-standalone">
          <h2>Standalone component</h2>
          <p>The sidebar renders only the controls in a config; <code>ButtonGroup</code> is exported on its own and rendered here by the real component. Last action: <code>{log}</code></p>
          <div className="dialkit-root" data-theme={theme}>
            <div className="dialkit-panel showcase-standalone-panel">
              <ButtonGroup
                buttons={[
                  { label: 'Replay', onClick: () => { t.replay(); setLog('ButtonGroup: Replay'); } },
                  { label: 'Pause', onClick: () => { t.pause(); setLog('ButtonGroup: Pause'); } },
                ]}
              />
            </div>
          </div>
          <h2>Defaults</h2>
          <p>Puts Card, Caption and Grid off their defaults, or back. A slider marks its default with a dot and holds a drag there for a moment; every other control shows a reset button while it is off its default.</p>
          <div className="showcase-defaults">
            <button
              type="button"
              className="showcase-theme"
              onClick={() => { for (const [id, values] of Object.entries(OFF_DEFAULTS)) DialStore.updateValues(id, values); }}
            >
              Off defaults
            </button>
            <button
              type="button"
              className="showcase-theme"
              onClick={() => { for (const id of Object.keys(OFF_DEFAULTS)) DialStore.updateValues(id, { ...DialStore.getDefaults(id) }); }}
            >
              Back to defaults
            </button>
          </div>
        </aside>
      </main>

      <DialTimeline theme={theme} defaultVisible defaultOpen />
      <DialRoot theme={theme} position="top-right" />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Showcase />
  </StrictMode>,
);
