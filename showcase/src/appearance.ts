// The "Appearance" Subject (#50): Dialstudio tuning its own look. The design variables of src/styles/theme.css are its
// controls: the Slate palette, type, sizes, radii and shadows every control reads (`--dial-*`), and the host page's
// own (`--dialstudio-*`: sidebar, stage). Their
// defaults are read from theme.css itself, so theme.css stays the one place the look is written down; the current
// values are laid over it as a stylesheet, in the showcase's page and in the workbench's host page.
//
// Sections, labels and hints are data like any Subject's (docs/adr/0003), in
// showcase/dialstudio/works/default/appearance.json, which is committed with the values.
//
// No DOM and no React here: showcase/save-appearance.ts uses the same table to save the values into theme.css.

/** Which theme a variable belongs to: one value for both, or one in each. */
type Scope = 'any' | 'dark' | 'light';
/** Where it is set: the palette (on `.dialkit-root` and the host page's `.dialstudio-workbench`), every `.dialkit-root`,
 * or the host page's <html> (`.dialstudio-host`). */
type Place = 'palette' | 'dial' | 'host';
/** A slider: a number written with a unit (px, %) or none (a font weight). */
type Slider = { kind: 'px' | 'percent' | 'number'; range: [min: number, max: number, step: number] };
/** A colour, or a free CSS value (a shadow, a font stack). */
type Free = { kind: 'color' | 'text' };
/** A dropdown of named CSS values (the font), by option value; a value theme.css has that is not among them is offered
 * as its own option, so reading theme.css never fails and saving writes it back as it was. */
type Choice = { kind: 'choice'; choices: Record<string, { label: string; css: string }> };
/** A switch between two CSS values (tabular figures on or off). */
type Toggle = { kind: 'toggle'; on: string; off: string };
type Kind = Slider | Free | Choice | Toggle;

export type AppearanceVariable = {
  /** The control's key in the Subject. */
  key: string;
  /** The CSS custom property, with its leading `--`. */
  name: string;
  scope: Scope;
  place: Place;
} & Kind;

export type AppearanceValues = Record<string, string | number | boolean>;

const palette = (step: number): AppearanceVariable => ({ key: `slate${step}`, name: `--dial-slate-${step}`, scope: 'any', place: 'palette', kind: 'color' });
const dial = (key: string, name: string, type: Kind): AppearanceVariable => ({ key, name: `--dial-${name}`, scope: 'any', place: 'dial', ...type });
const px = (min: number, max: number, step = 1): Slider => ({ kind: 'px', range: [min, max, step] });
const TEXT: Free = { kind: 'text' };
const WEIGHT: Slider = { kind: 'number', range: [100, 900, 100] };
/** A variable with a value in dark and one in light: two controls, `dark…` and `light…`. */
const both = (key: string, name: string, place: 'dial' | 'host', type: Kind): AppearanceVariable[] =>
  (['dark', 'light'] as const).map((scope) => ({ key: scope + key[0].toUpperCase() + key.slice(1), name: (place === 'host' ? '--dialstudio-' : '--dial-') + name, scope, place, ...type }));
const COLOR: Free = { kind: 'color' };

/**
 * Every variable the Subject covers, in the order its controls are declared. The colour roles (`--dial-surface`,
 * `--dial-text-label`…) are not here: each is a fixed step of the palette in dark and in light (theme.css), so a
 * palette step moves every role on it.
 */
export const APPEARANCE: readonly AppearanceVariable[] = [
  ...[50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map(palette),
  // The visual line's font choice (Chakra Petch or the system font); option labels within the label limit.
  dial('fontUi', 'font-ui', {
    kind: 'choice',
    choices: {
      chakra: { label: 'Chakra', css: "'Chakra Petch', system-ui, sans-serif" },
      system: { label: '系统字体', css: "system-ui, -apple-system, 'SF Pro Display', sans-serif" },
    },
  }),
  dial('fontMono', 'font-mono', TEXT),
  dial('fontValue', 'font-value', TEXT),
  dial('fontNumeric', 'font-numeric', { kind: 'toggle', on: 'tabular-nums', off: 'normal' }),
  dial('letterSpacingTitle', 'letter-spacing-title', TEXT),
  dial('fontSizeTitle', 'font-size-title', px(9, 24, 0.5)),
  dial('fontSizeLabel', 'font-size-label', px(9, 20, 0.5)),
  dial('fontSizeSmall', 'font-size-small', px(8, 18, 0.5)),
  dial('fontSizeCaption', 'font-size-caption', px(8, 16, 0.5)),
  dial('fontSizeMicro', 'font-size-micro', px(7, 14, 0.5)),
  dial('fontWeightLabel', 'font-weight-label', WEIGHT),
  dial('fontWeightValue', 'font-weight-value', WEIGHT),
  dial('fontWeightTitle', 'font-weight-title', WEIGHT),
  dial('rowHeight', 'row-height', px(20, 56)),
  dial('rowGap', 'row-gap', px(0, 16)),
  dial('panelPaddingX', 'panel-padding-x', px(0, 32)),
  dial('panelPaddingY', 'panel-padding-y', px(0, 32)),
  dial('controlPaddingX', 'control-padding-x', px(0, 24)),
  dial('sliderPaddingLeft', 'slider-padding-left', px(0, 24)),
  dial('labelGap', 'label-gap', px(0, 24)),
  dial('inlineGap', 'inline-gap', px(0, 24)),
  dial('segmentedPadding', 'segmented-padding', px(0, 8)),
  { key: 'sidebarWidth', name: '--dialstudio-sidebar-width', scope: 'any', place: 'host', ...px(200, 480) },
  dial('subjectSize', 'subject-size', px(20, 44)),
  dial('playbarHeight', 'playbar-height', px(28, 64)),
  dial('radius', 'radius', px(0, 20)),
  dial('radiusPanel', 'radius-panel', px(0, 32)),
  dial('radiusMenu', 'radius-menu', px(0, 32)),
  dial('radiusSegment', 'radius-segment', px(0, 16)),
  dial('radiusSwatch', 'radius-swatch', px(0, 99)),
  ...both('shadow', 'shadow', 'dial', TEXT),
  ...both('shadowCollapsed', 'shadow-collapsed', 'dial', TEXT),
  ...both('shadowDropdown', 'shadow-dropdown', 'dial', TEXT),
  ...both('quietFill', 'quiet-fill', 'dial', { kind: 'percent', range: [0, 30, 1] }),
  ...both('timelineClipOverlay', 'timeline-clip-overlay', 'dial', COLOR),
  dial('backdropBlur', 'backdrop-blur', px(0, 40)),
  { key: 'stageBg', name: '--dialstudio-stage-bg', scope: 'any', place: 'host', kind: 'color' },
  ...['surround', 'sidebar-border', 'sidebar-text', 'note-text', 'toggle-bg', 'toggle-text', 'toggle-hover-bg', 'toggle-hover-text']
    .flatMap((name) => both(name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), name, 'host', COLOR)),
];

// Where each place's variables are written in theme.css. A light value is in two blocks, picked by the attribute and by
// the system setting; both are read and written. The palette's block is `.dialkit-root, .dialstudio-workbench`.
const BLOCKS: Record<Place, Record<'base' | 'light' | 'system', string>> = {
  palette: { base: '.dialstudio-workbench', light: '', system: '' },
  dial: { base: '.dialkit-root', light: '.dialkit-root[data-theme="light"]', system: '.dialkit-root[data-theme="system"]' },
  host: { base: '.dialstudio-host', light: '.dialstudio-host[data-theme="light"]', system: '.dialstudio-host:not([data-theme="dark"])' },
};

function blocksOf(variable: AppearanceVariable): string[] {
  const blocks = BLOCKS[variable.place];
  return variable.scope === 'light' ? [blocks.light, blocks.system] : [blocks.base];
}

/** The first rule in `css` whose selector is exactly `selector`, as [start, end) of its body. */
function findBlock(css: string, selector: string): [number, number] {
  const pattern = new RegExp(`(^|\\n)[ \\t]*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`);
  const match = pattern.exec(css);
  if (!match) throw new Error(`theme.css has no rule for ${selector}`);
  const start = match.index + match[0].length;
  const end = css.indexOf('}', start);
  return [start, end];
}

const declaration = (name: string) => new RegExp(`(${name.replace(/[-]/g, '\\-')}\\s*:\\s*)([^;]+)(;)`);

/** A value as written in CSS. */
export function cssValue(variable: AppearanceVariable, value: string | number | boolean): string {
  if (variable.kind === 'px') return `${value}px`;
  if (variable.kind === 'percent') return `${value}%`;
  if (variable.kind === 'toggle') return value ? variable.on : variable.off;
  if (variable.kind === 'choice') return variable.choices[String(value)]?.css ?? String(value);
  return String(value);
}

function fromCss(variable: AppearanceVariable, text: string): string | number | boolean {
  if (variable.kind === 'toggle') return text === variable.on;
  if (variable.kind === 'choice') return Object.keys(variable.choices).find((key) => variable.choices[key].css === text) ?? text;
  if ('range' in variable) {
    const n = parseFloat(text);
    if (!Number.isFinite(n)) throw new Error(`${variable.name} in theme.css is not a number: ${text}`);
    return n;
  }
  return text;
}

/** The values theme.css gives each variable: the Subject's defaults. */
export function readTheme(css: string): AppearanceValues {
  const values: AppearanceValues = {};
  for (const variable of APPEARANCE) {
    const [start, end] = findBlock(css, blocksOf(variable)[0]);
    const match = declaration(variable.name).exec(css.slice(start, end));
    if (!match) throw new Error(`theme.css does not set ${variable.name} in ${blocksOf(variable)[0]}`);
    values[variable.key] = fromCss(variable, match[2].trim());
  }
  return values;
}

/** theme.css with `values` written in as the variables' values; keys not given keep theirs. */
export function writeTheme(css: string, values: AppearanceValues): string {
  let out = css;
  for (const variable of APPEARANCE) {
    if (!(variable.key in values)) continue;
    const text = cssValue(variable, values[variable.key]);
    for (const selector of blocksOf(variable)) {
      const [start, end] = findBlock(out, selector);
      const body = out.slice(start, end);
      if (!declaration(variable.name).test(body)) throw new Error(`theme.css does not set ${variable.name} in ${selector}`);
      out = out.slice(0, start) + body.replace(declaration(variable.name), `$1${text}$3`) + out.slice(end);
    }
  }
  return out;
}

/** The values in a Subject file that the Subject can use, over `defaults`: one per variable, of the default's type. */
export function keptValues(file: { values?: Record<string, unknown> } | null | undefined, defaults: AppearanceValues): AppearanceValues {
  const values: AppearanceValues = { ...defaults };
  for (const { key } of APPEARANCE) {
    const value = file?.values?.[key];
    if (typeof value === typeof defaults[key]) values[key] = value as string | number | boolean;
  }
  return values;
}

/** The Subject's controls, with theme.css's values as defaults. */
export function appearanceConfig(defaults: AppearanceValues) {
  const config: Record<string, unknown> = {};
  for (const variable of APPEARANCE) {
    const value = defaults[variable.key];
    if ('range' in variable) config[variable.key] = [value, ...variable.range];
    else if (variable.kind === 'toggle') config[variable.key] = value;
    else if (variable.kind === 'choice') {
      const options = Object.entries(variable.choices).map(([key, choice]) => ({ value: key, label: choice.label }));
      if (!(String(value) in variable.choices)) options.unshift({ value: String(value), label: '当前' });
      config[variable.key] = { type: 'select', options, default: value };
    } else config[variable.key] = { type: variable.kind, default: value };
  }
  return config;
}

/**
 * The stylesheet that lays `values` over theme.css. One more element in each selector than theme.css's, so it wins
 * wherever it is in the document; a light value wins over a dark one exactly as in theme.css.
 */
export function appearanceCss(values: AppearanceValues): string {
  const declarations = (place: Place, scopes: Scope[]) =>
    APPEARANCE.filter((v) => v.place === place && scopes.includes(v.scope) && v.key in values)
      .map((v) => `${v.name}: ${cssValue(v, values[v.key])};`)
      .join(' ');
  return [
    `html .dialkit-root, html .dialstudio-workbench { ${declarations('palette', ['any'])} }`,
    `html ${BLOCKS.dial.base} { ${declarations('dial', ['any', 'dark'])} }`,
    `html ${BLOCKS.dial.light} { ${declarations('dial', ['light'])} }`,
    `@media (prefers-color-scheme: light) { html ${BLOCKS.dial.system} { ${declarations('dial', ['light'])} } }`,
    `html${BLOCKS.host.base} { ${declarations('host', ['any', 'dark'])} }`,
    `html${BLOCKS.host.light} { ${declarations('host', ['light'])} }`,
    `@media (prefers-color-scheme: light) { html${BLOCKS.host.system} { ${declarations('host', ['light'])} } }`,
  ].join('\n');
}
