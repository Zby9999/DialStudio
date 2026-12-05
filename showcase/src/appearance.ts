// The "工作台外观" Subject (#50): Dialstudio tuning its own look. Every design variable of src/styles/theme.css is a
// control: the `--dial-*` ones every control reads, and the host page's `--dialstudio-*` ones (sidebar, stage). Their
// defaults are read from theme.css itself, so theme.css stays the one place the look is written down; the current
// values are laid over it as a stylesheet, in the showcase's page and in the workbench's host page.
//
// Sections, labels and hints are data like any Subject's (docs/adr/0003), in
// showcase/dialstudio/works/default/appearance.json, which is committed with the values.
//
// No DOM and no React here: showcase/save-appearance.ts uses the same table to save the values into theme.css.

/** Which theme a variable belongs to: one value for both, or one in each. */
type Scope = 'any' | 'dark' | 'light';
/** How a value is edited: a colour, a free CSS value (shadows), or a number in px or %. */
type Kind = 'color' | 'text' | 'px' | 'percent';

export type AppearanceVariable = {
  /** The control's key in the Subject. */
  key: string;
  /** The CSS custom property, with its leading `--`. */
  name: string;
  scope: Scope;
  /** On the host page's <html> (`.dialstudio-host`) rather than every `.dialkit-root`. */
  host: boolean;
  kind: Kind;
  /** A slider's [min, max, step], for px and %. */
  range?: [number, number, number];
};

export type AppearanceValues = Record<string, string | number>;

const camel = (name: string) => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const themed = (names: readonly string[], host: boolean, kind: (name: string) => Kind): AppearanceVariable[] =>
  (['dark', 'light'] as const).flatMap((scope) =>
    names.map((name) => {
      const prefix = host ? '--dialstudio-' : '--dial-';
      const key = scope + camel(`-${name}`);
      const k = kind(name);
      return { key, name: prefix + name, scope, host, kind: k, ...(k === 'percent' ? { range: [0, 30, 1] as [number, number, number] } : {}) };
    }),
  );

const PALETTE = ['surface', 'surface-hover', 'surface-active', 'surface-subtle', 'glass-bg', 'dropdown-bg', 'border', 'border-hover', 'focus-ring', 'shadow', 'shadow-collapsed', 'shadow-dropdown'];
const TEXT = ['text-root', 'text-section', 'text-label', 'text-focus', 'text-primary', 'text-secondary', 'text-tertiary', 'quiet-fill', 'timeline-clip-overlay'];
const HOST = ['surround', 'sidebar-bg', 'sidebar-border', 'sidebar-text', 'note-text', 'toggle-bg', 'toggle-text', 'toggle-hover-bg', 'toggle-hover-text'];

const size = (key: string, name: string, range: [number, number, number], host = false): AppearanceVariable => ({ key, name, scope: 'any', host, kind: 'px', range });

/** Every variable the Subject covers, in the order its controls are declared. */
export const APPEARANCE: readonly AppearanceVariable[] = [
  ...themed(PALETTE, false, (name) => (name.startsWith('shadow') ? 'text' : 'color')),
  ...themed(TEXT, false, (name) => (name === 'quiet-fill' ? 'percent' : 'color')),
  size('rowHeight', '--dial-row-height', [20, 56, 1]),
  size('rowGap', '--dial-row-gap', [0, 16, 1]),
  size('backdropBlur', '--dial-backdrop-blur', [0, 40, 1]),
  size('sidebarWidth', '--dialstudio-sidebar-width', [200, 480, 1], true),
  size('subjectSize', '--dial-subject-size', [20, 44, 1]),
  size('playbarHeight', '--dial-playbar-height', [28, 64, 1]),
  size('radius', '--dial-radius', [0, 20, 1]),
  { key: 'stageBg', name: '--dialstudio-stage-bg', scope: 'any', host: true, kind: 'color' },
  ...themed(HOST, true, () => 'color'),
];

// Where each kind of variable is written in theme.css. A light value is in two blocks, picked by the attribute and
// by the system setting; both are read and written.
const BLOCKS: Record<'dial' | 'host', Record<'base' | 'light' | 'system', string>> = {
  dial: { base: '.dialkit-root', light: '.dialkit-root[data-theme="light"]', system: '.dialkit-root[data-theme="system"]' },
  host: { base: '.dialstudio-host', light: '.dialstudio-host[data-theme="light"]', system: '.dialstudio-host:not([data-theme="dark"])' },
};

function blocksOf(variable: AppearanceVariable): string[] {
  const blocks = BLOCKS[variable.host ? 'host' : 'dial'];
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
export function cssValue(variable: AppearanceVariable, value: string | number): string {
  if (variable.kind === 'px') return `${value}px`;
  if (variable.kind === 'percent') return `${value}%`;
  return String(value);
}

function fromCss(variable: AppearanceVariable, text: string): string | number {
  if (variable.kind === 'px' || variable.kind === 'percent') {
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
    if (typeof value === typeof defaults[key]) values[key] = value as string | number;
  }
  return values;
}

/** The Subject's controls, with theme.css's values as defaults. */
export function appearanceConfig(defaults: AppearanceValues) {
  const config: Record<string, unknown> = {};
  for (const variable of APPEARANCE) {
    const value = defaults[variable.key];
    if (variable.kind === 'px' || variable.kind === 'percent') config[variable.key] = [value, ...variable.range!];
    else config[variable.key] = { type: variable.kind, default: value };
  }
  return config;
}

/**
 * The stylesheet that lays `values` over theme.css. One more element in each selector than theme.css's, so it wins
 * wherever it is in the document; a light value wins over a dark one exactly as in theme.css.
 */
export function appearanceCss(values: AppearanceValues): string {
  const declarations = (host: boolean, scopes: Scope[]) =>
    APPEARANCE.filter((v) => v.host === host && scopes.includes(v.scope) && v.key in values)
      .map((v) => `${v.name}: ${cssValue(v, values[v.key])};`)
      .join(' ');
  return [
    `html ${BLOCKS.dial.base} { ${declarations(false, ['any', 'dark'])} }`,
    `html ${BLOCKS.dial.light} { ${declarations(false, ['light'])} }`,
    `@media (prefers-color-scheme: light) { html ${BLOCKS.dial.system} { ${declarations(false, ['light'])} } }`,
    `html${BLOCKS.host.base} { ${declarations(true, ['any', 'dark'])} }`,
    `html${BLOCKS.host.light} { ${declarations(true, ['light'])} }`,
    `@media (prefers-color-scheme: light) { html${BLOCKS.host.system} { ${declarations(true, ['light'])} } }`,
  ].join('\n');
}
