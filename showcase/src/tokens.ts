// The "Theme" Subject: the design variables of src/styles/theme.css as controls, so the look can be tuned in
// the workbench. Defaults are the Figma "DialStudio — Compact (Slate)" values (file K2tAPyqVg6n7HkGkJ8HE3a,
// collections "DialStudio Theme", "DialStudio Metrics", "Slate Low-Chroma", text styles DialStudio/*).
// The values are applied as a stylesheet laid over theme.css, in this page and in the workbench's host page;
// theme.css itself is unchanged until a checkpoint copies the agreed values into it.
import { useEffect } from 'react';
import { useDialKit, type SubjectConfig } from 'dialstudio';
import { hostDocument } from './theme';

export const themeTokens = {
  // Slate Low-Chroma palette
  slate50: '#f9fafb',
  slate100: '#f3f4f5',
  slate200: '#e6e8e9',
  slate300: '#d2d4d7',
  slate400: '#9ca0a6',
  slate500: '#6d737c',
  slate600: '#4e555f',
  slate700: '#3a414b',
  slate800: '#242932',
  slate900: '#131820',
  slate950: '#04070e',
  // Type
  font: {
    type: 'select',
    options: [
      { value: 'chakra', label: 'Chakra Petch' },
      { value: 'system', label: 'System' },
    ],
    default: 'chakra',
  },
  tabularValues: true,
  sizeLabel: [13, 10, 16, 0.5],
  sizeTitle: [15, 11, 20, 0.5],
  weightLabel: [400, 300, 700, 100],
  weightValue: [500, 300, 700, 100],
  weightTitle: [600, 300, 700, 100],
  // Metrics
  rowHeight: [28, 20, 44, 1],
  rowGap: [4, 0, 12, 1],
  radius: [4, 0, 16, 1],
  radiusPanel: [14, 0, 24, 1],
  radiusSegment: [3, 0, 12, 1],
  radiusSwatch: [99, 0, 99, 1],
  controlPaddingX: [8, 0, 20, 1],
  sliderPaddingLeft: [8, 0, 20, 1],
  labelGap: [8, 0, 24, 1],
  inlineGap: [8, 0, 24, 1],
  panelPaddingX: [12, 0, 24, 1],
  panelPaddingY: [10, 0, 24, 1],
  segmentedPadding: [2, 0, 8, 1],
} satisfies SubjectConfig;

type Tokens = {
  [K in keyof typeof themeTokens]: (typeof themeTokens)[K] extends [number, number, number, number]
    ? number
    : (typeof themeTokens)[K] extends boolean
      ? boolean
      : string;
};

// Which palette step each colour role takes, dark and light (Figma "DialStudio Theme").
const ROLES: Record<string, [dark: number, light: number]> = {
  surface: [800, 100],
  'surface-hover': [700, 200],
  'surface-active': [700, 200],
  'surface-subtle': [800, 100],
  'text-root': [50, 950],
  'text-section': [300, 700],
  'text-label': [300, 600],
  'text-focus': [50, 950],
  'text-primary': [100, 900],
  'text-secondary': [400, 500],
  'text-tertiary': [500, 400],
  border: [800, 200],
  'border-hover': [600, 300],
  'focus-ring': [400, 500],
  'glass-bg': [900, 50],
  'dropdown-bg': [800, 50],
  pill: [700, 200],
};

const CHAKRA_HREF = 'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;500;600&display=swap';
const STYLE_ID = 'dialstudio-showcase-tokens';
const FONT_ID = 'dialstudio-showcase-font';

function colors(t: Tokens, mode: 0 | 1): string {
  return Object.entries(ROLES)
    .map(([role, steps]) => `--dial-${role}: ${t[`slate${steps[mode]}` as keyof Tokens]};`)
    .join(' ');
}

export function tokensCss(t: Tokens): string {
  const ui = t.font === 'chakra' ? "'Chakra Petch', system-ui, sans-serif" : "system-ui, -apple-system, 'SF Pro Display', sans-serif";
  const metrics = [
    `--dial-font-ui: ${ui};`,
    '--dial-font-value: var(--dial-font-ui);',
    `--dial-font-numeric: ${t.tabularValues ? 'tabular-nums' : 'normal'};`,
    `--dial-font-size-label: ${t.sizeLabel}px;`,
    `--dial-font-size-title: ${t.sizeTitle}px;`,
    `--dial-font-weight-label: ${t.weightLabel};`,
    `--dial-font-weight-value: ${t.weightValue};`,
    `--dial-font-weight-title: ${t.weightTitle};`,
    `--dial-row-height: ${t.rowHeight}px;`,
    `--dial-row-gap: ${t.rowGap}px;`,
    `--dial-radius: ${t.radius}px;`,
    `--dial-radius-panel: ${t.radiusPanel}px;`,
    `--dial-radius-segment: ${t.radiusSegment}px;`,
    `--dial-radius-swatch: ${t.radiusSwatch}px;`,
    `--dial-control-padding-x: ${t.controlPaddingX}px;`,
    `--dial-slider-padding-left: ${t.sliderPaddingLeft}px;`,
    `--dial-label-gap: ${t.labelGap}px;`,
    `--dial-inline-gap: ${t.inlineGap}px;`,
    `--dial-panel-padding-x: ${t.panelPaddingX}px;`,
    `--dial-panel-padding-y: ${t.panelPaddingY}px;`,
    `--dial-segmented-padding: ${t.segmentedPadding}px;`,
  ].join(' ');
  const dark = colors(t, 0);
  const light = colors(t, 1);
  return [
    `.dialkit-root { ${metrics} ${dark} }`,
    `.dialkit-root[data-theme="light"] { ${light} }`,
    `@media (prefers-color-scheme: light) { .dialkit-root[data-theme="system"] { ${light} } }`,
    // The host page's sidebar takes the panel's background, so the panel sits on its own colour.
    `.dialstudio-sidebar { background: ${t.slate900} !important; }`,
    `html:has(.dialkit-root[data-theme="light"]) .dialstudio-sidebar { background: ${t.slate50} !important; }`,
  ].join('\n');
}

function apply(doc: Document, css: string): void {
  if (!doc.getElementById(FONT_ID)) {
    const link = doc.createElement('link');
    link.id = FONT_ID;
    link.rel = 'stylesheet';
    link.href = CHAKRA_HREF;
    doc.head.append(link);
  }
  let style = doc.getElementById(STYLE_ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = STYLE_ID;
  }
  // Last in <head>, so it wins over theme.css at equal specificity.
  doc.head.append(style);
  style.textContent = css;
}

/** Registers the Theme Subject and lays its values over theme.css, here and in the workbench's host page. */
export function useThemeTokens(): void {
  const t = useDialKit('Theme', themeTokens, { id: 'theme' }) as unknown as Tokens;
  const css = tokensCss(t);
  useEffect(() => {
    apply(document, css);
    const host = hostDocument();
    if (host) apply(host, css);
  }, [css]);
}
