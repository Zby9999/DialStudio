// Every control Dialstudio has, rendered by the real components, for tuning the look in the
// workbench. Open it through the workbench (/__dialstudio): the controls are in the sidebar, the
// stage shows what they drive, the timeline dock sits at the bottom of the stage. Opened directly,
// the page draws its own floating panel instead.
import { StrictMode, useState } from 'react';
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

// Subject 1: one of every single-value control.
const basics = {
  size: [64, 16, 160, 1],
  radius: [12, 0, 48],
  opacity: 0.9,
  rotate: [0, -180, 180, 1],
  visible: true,
  outline: false,
  title: 'Compact Slate',
  caption: { type: 'text', default: '', placeholder: 'Add a caption…' },
  accent: '#7c8aa5',
  surface: 'oklch(0.32 0.02 255)',
  shape: {
    type: 'select',
    options: [
      { value: 'square', label: 'Square' },
      { value: 'circle', label: 'Circle' },
      { value: 'pill', label: 'Pill' },
    ],
    default: 'square',
  },
  cover: { type: 'image', options: IMAGES },
  // A position: a pair, each value read by its own key (b.offsetX, b.offsetY), with its own range (#56).
  offset: { type: 'pair', of: { offsetX: [0, -1, 1, 0.01], offsetY: [0, -1, 1, 0.01] } },
} satisfies SubjectConfig;

// Subject 2: the transition editor, both spring forms and an easing curve.
const motionConfig = {
  enter: { type: 'spring', visualDuration: 0.4, bounce: 0.25 },
  settle: { type: 'spring', stiffness: 220, damping: 22, mass: 1 },
  fade: { type: 'easing', duration: 0.3, ease: [0.25, 0.1, 0.25, 1] },
} satisfies SubjectConfig;

// Subject 3: a lone button, then consecutive actions, which stack into a button group (the Section "按钮组" in
// showcase/dialstudio/works/default/actions.json puts them under a title).
const actions = {
  shuffle: { type: 'action', label: 'Shuffle' },
  invert: { type: 'action', label: 'Invert' },
  randomize: { type: 'action', label: 'Random' },
  reset: { type: 'action', label: 'Reset' },
} satisfies SubjectConfig;

// Subject 4: controls in Sections. Sections, labels and hints are data, not code (docs/adr/0003): see "structure"
// in showcase/dialstudio/works/default/*.json.
const sections = {
  gap: [12, 0, 48, 1],
  columns: [3, 1, 6, 1],
  shadowBlur: [16, 0, 64],
  spread: [0, -16, 16, 1],
  shadowTint: '#000000',
  jitter: [0.2, 0, 1],
  depth: [2, 0, 8, 1],
  wrap: true,
} satisfies SubjectConfig;

// Subject 5: its label, Spacing, starts with the letter of the Subject labelled Sections, so the workbench's
// initials bar shows both with two letters (Sp, Se). /lone.html is a page with a single Subject, where the bar is not shown.
const spacing = {
  padding: [16, 0, 48, 1],
  inset: [0, 0, 32, 1],
} satisfies SubjectConfig;

// Subject 6: the default value made visible (Ticket #14). The slider has a dot at its default and holds a drag
// there for a moment; every control without a track shows a reset button while it is off its default. The stage's
// "偏离默认" and "回到默认" buttons put the whole Subject in either state.
const defaultsConfig = {
  level: [50, 0, 100, 1],
  fine: [0.25, 0, 1],
  enabled: true,
  name: 'Default',
  tint: '#7c8aa5',
  mode: { type: 'select', options: ['auto', 'manual', 'off'], default: 'auto' },
  picture: { type: 'image', options: IMAGES },
  ease: { type: 'spring', visualDuration: 0.3, bounce: 0.2 },
} satisfies SubjectConfig;

const OFF_DEFAULTS: Record<string, DialValue> = {
  level: 80,
  fine: 0.7,
  enabled: false,
  name: 'Changed',
  tint: '#d9534f',
  mode: 'manual',
  picture: IMAGES[1].value,
  ease: { type: 'spring', visualDuration: 0.6, bounce: 0.5 },
};

// Subject 7: paired controls (Ticket #22). Two values in one row, each read by its own key (p.l, p.r...). `inner`
// starts unlocked, `outer` locked, `gaps` has no lock. Labels and the values' names are in "structure" in
// showcase/dialstudio/works/default/pairs.json. "偏离默认" and "回到默认" switch the Subject's state.
const pairsConfig = {
  inner: { type: 'pair', of: { l: 12, r: 12 }, range: [0, 48, 1], lock: 'unlocked' },
  outer: { type: 'pair', of: { t: 8, b: 8 }, range: [0, 48, 1], lock: 'locked' },
  gaps: { type: 'pair', of: { x: 4, y: 16 }, range: [0, 32, 1] },
  // A position, which the pair takes over from the pad (#56): each value with its own range, negative allowed.
  spot: { type: 'pair', of: { h: [0, -60, 60, 1], v: [0, -30, 30, 1] } },
} satisfies SubjectConfig;

// Subject 8: archived (Ticket #13), with `"archived": true` in showcase/dialstudio/works/default/shelved.json. It is
// not in the initials bar; its value still tilts the grid's tiles. `dialstudio restore shelved` brings it back and
// `dialstudio archive <subject>` archives another; the sidebar has no button for either (#77).
const shelved = {
  tilt: [6, 0, 20, 1],
} satisfies SubjectConfig;

const PAIRS_OFF_DEFAULTS: Record<string, DialValue> = { l: 4, r: 28, t: 20, b: 20, x: 12, y: 2, h: -40, v: 18 };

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
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' },
];

function Showcase() {
  const [theme, setTheme] = useShowcaseTheme();
  const [log, setLog] = useState('—');
  const inWorkbench = hostDocument() !== null;

  const b = useDialKit('Basics', basics, { id: 'basics' });
  const m = useDialKit('Motion', motionConfig, { id: 'motion' });
  const s = useDialKit('Sections', sections, { id: 'sections' });
  useDialKit('Buttons', actions, { id: 'actions', onAction: (path) => setLog(path) });
  const sp = useDialKit('Spacing', spacing, { id: 'spacing' });
  useDialKit('Defaults', defaultsConfig, { id: 'defaults' });
  const p = useDialKit('Pairs', pairsConfig, { id: 'pairs' });
  const sh = useDialKit('Archived', shelved, { id: 'shelved' });
  // `?still` keeps the timeline paused at 0, so screenshots of the page are repeatable.
  const t = useDialTimeline('Intro', timelineConfig, { id: 'intro', loop: true, autoplay: !STILL });
  // Last, so its initials button is last: the workbench's own look (#50).
  useAppearanceSubject();

  const card = t.card.current;
  const radius = b.shape === 'circle' ? '50%' : b.shape === 'pill' ? '999px' : `${b.radius}px`;

  return (
    <div className="showcase" data-theme={theme}>
      <header className="showcase-bar">
        <strong>Dialstudio 组件展示</strong>
        <div className="showcase-themes" role="radiogroup" aria-label="主题">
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
        <a className="showcase-link" href="/lone.html">只有一个 Subject 的页面</a>
        <a className="showcase-link" href="/playbar.html">播放条：可拖动</a>
        <a className="showcase-link" href="/replay.html">播放条：只有重播</a>
        <a className="showcase-link" href="/tokens.html">颜色 token</a>
        <a className="showcase-link" href="/poster.html">海报（3:4）</a>
        {!inWorkbench && (
          <a className="showcase-link" href="/__dialstudio">在工作台中打开</a>
        )}
      </header>

      <main className="showcase-stage">
        <figure
          className="showcase-card"
          style={{
            opacity: (b.visible ? b.opacity : 0) * card.opacity,
            transform: `translate(${b.offsetX * 80}px, ${-b.offsetY * 80 + card.y}px) rotate(${b.rotate}deg) scale(${card.scale})`,
            borderRadius: radius,
            outline: b.outline ? `2px solid ${b.accent}` : 'none',
            background: b.surface,
            boxShadow: `0 ${s.shadowBlur / 3}px ${s.shadowBlur}px ${s.spread}px ${s.shadowTint}55`,
            width: b.size * 3,
            transition: `transform ${'visualDuration' in m.enter ? m.enter.visualDuration ?? 0.3 : 0.3}s`,
          }}
        >
          {b.cover && <img src={b.cover} alt="" style={{ borderRadius: `calc(${radius} - 4px)` }} />}
          <figcaption style={{ color: b.accent, opacity: t.caption.current.opacity, transform: `translateX(${t.caption.current.x}px)` }}>
            {b.title}
            {b.caption && <small>{b.caption}</small>}
          </figcaption>
        </figure>

        <section className="showcase-grid" style={{ gap: s.gap, gridTemplateColumns: `repeat(${s.columns}, 56px)`, padding: sp.padding, margin: sp.inset }}>
          {Array.from({ length: s.columns * 2 }, (_, i) => (
            <span key={i} style={{ background: b.accent, borderRadius: radius, opacity: 0.25 + (i % 4) * 0.15, transform: `rotate(${sh.tilt}deg)` }} />
          ))}
        </section>

        <aside className="showcase-standalone">
          <h2>独立组件</h2>
          <p>侧栏只渲染配置里的控件；<code>ButtonGroup</code> 是单独导出的组件，在这里用真实组件渲染。最近的 action：<code>{log}</code></p>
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
          <h2>默认值</h2>
          <p>Subject「Defaults」（<code>defaults</code>）：滑杆上的点标出默认值，拖过它时停顿一下；其余控件偏离默认值时出现 reset 按钮。</p>
          <div className="showcase-defaults">
            <button type="button" className="showcase-theme" onClick={() => DialStore.updateValues('defaults', OFF_DEFAULTS)}>偏离默认</button>
            <button type="button" className="showcase-theme" onClick={() => DialStore.updateValues('defaults', { ...DialStore.getDefaults('defaults') })}>回到默认</button>
          </div>
          <h2>成对控件</h2>
          <p>Subject「Pairs」（<code>pairs</code>）：一行调两个值，各有键名（<code>p.l</code>、<code>p.r</code>）。内边距未锁，外边距已锁（拖任意一个两个一起动），间隔没有锁，位置的两个值各有范围，可为负。</p>
          <div className="showcase-defaults">
            <button type="button" className="showcase-theme" onClick={() => DialStore.updateValues('pairs', { ...PAIRS_OFF_DEFAULTS, inner: false, outer: true })}>偏离默认</button>
            <button type="button" className="showcase-theme" onClick={() => DialStore.updateValues('pairs', { ...DialStore.getDefaults('pairs') })}>回到默认</button>
          </div>
          <div
            className="showcase-pair-box"
            style={{ padding: `${p.t}px ${p.r}px ${p.b}px ${p.l}px`, columnGap: p.x, rowGap: p.y, border: `1px solid ${b.accent}`, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' }}
          >
            {Array.from({ length: 6 }, (_, i) => <span key={i} style={{ height: 12, background: b.accent, opacity: i === 0 ? 1 : 0.4, transform: i === 0 ? `translate(${p.h}px, ${-p.v}px)` : undefined }} />)}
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
