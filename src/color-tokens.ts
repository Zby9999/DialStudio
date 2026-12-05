// Color tokens (Ticket #23): the page's own colors, as CSS variables on its root element, offered by a color control
// beside its picker. A chosen token is kept as a reference, `var(--name)`, in the Subject file and handed to the
// component as is, so it follows the token wherever the page uses it. Reading happens in the page's document: in the
// workbench the store runs in the stage iframe, and the sidebar asks it (docs/adr/0004).
import { parseColor } from './color';

export type ColorToken = { name: string; value: string };

/** Dialstudio's own variables, never offered. */
const OWN_PREFIX = '--dial-';
function isColor(value: string): boolean {
  if (!value) return false;
  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') return CSS.supports('color', value);
  return parseColor(value) !== null;
}

/**
 * A color the picker can read: as declared when it can, else as the browser computes it (`rebeccapurple`,
 * `color-mix(…)` → `rgb(…)`), through a probe on the root that is removed at once.
 */
function readable(doc: Document, value: string): string {
  if (parseColor(value)) return value;
  const probe = doc.createElement('span');
  probe.style.color = value;
  probe.style.display = 'none';
  doc.documentElement.append(probe);
  const computed = doc.defaultView?.getComputedStyle(probe).color ?? '';
  probe.remove();
  return parseColor(computed) ? computed : value;
}

/** Whether a style rule's selector targets the root element itself (`:root`, `html`, `:root[data-theme="dark"]`). */
function targetsRoot(selector: string): boolean {
  return selector.split(',').some((part) => /^\s*(?::root|html)(?![\w-])[^\s>+~]*\s*$/i.test(part));
}

/** Custom property names declared for the root element, in the order the document declares them. */
function rootVariableNames(doc: Document): string[] {
  const names = new Set<string>();
  const declare = (style: CSSStyleDeclaration) => {
    for (let i = 0; i < style.length; i++) if (style[i].startsWith('--')) names.add(style[i]);
  };
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      const style = (rule as CSSStyleRule).style;
      if ('selectorText' in rule && style && targetsRoot((rule as CSSStyleRule).selectorText)) declare(style);
      // @media, @supports, @layer and the like hold rules of their own.
      const inner = (rule as CSSGroupingRule).cssRules;
      if (inner) visit(inner);
    }
  };
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // A cross-origin sheet cannot be read.
    }
    visit(rules);
  }
  declare(doc.documentElement.style);
  return [...names];
}

/**
 * The color tokens of `doc`'s root element: each variable declared for it whose value there is a color, in order,
 * without Dialstudio's own. With `names`, those only (each still has to be a color on the root).
 */
export function readColorTokens(doc: Document, names?: readonly string[]): ColorToken[] {
  const root = doc.documentElement;
  const view = doc.defaultView;
  if (!root || !view) return [];
  const computed = view.getComputedStyle(root);
  const tokens: ColorToken[] = [];
  for (const name of names ?? rootVariableNames(doc)) {
    if (!names && name.startsWith(OWN_PREFIX)) continue;
    const value = computed.getPropertyValue(name).trim();
    if (isColor(value)) tokens.push({ name, value: readable(doc, value) });
  }
  return tokens;
}

/**
 * Call `onChange` when the root's variables may have changed: a style sheet added, removed, loaded or rewritten (CSS
 * hot updates), or the root's own style or class changed. Calls are batched per frame. Returns the stop function.
 */
export function watchColorTokens(doc: Document, onChange: () => void): () => void {
  const view = doc.defaultView;
  if (!view || typeof view.MutationObserver !== 'function') return () => {};
  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = view.requestAnimationFrame(() => {
      frame = 0;
      onChange();
    });
  };
  const observer = new view.MutationObserver(schedule);
  // Any attribute of the root: style, class, data-theme and the like switch themes.
  observer.observe(doc.documentElement, { attributes: true });
  if (doc.head) observer.observe(doc.head, { subtree: true, childList: true, characterData: true, attributes: true });
  // A <link> finishing its load, wherever it is.
  const loaded = (event: Event) => { if ((event.target as Element | null)?.tagName === 'LINK') schedule(); };
  doc.addEventListener('load', loaded, true);
  // The system's light or dark mode, for tokens set in a prefers-color-scheme query.
  const scheme = view.matchMedia?.('(prefers-color-scheme: dark)');
  scheme?.addEventListener?.('change', schedule);
  return () => {
    scheme?.removeEventListener?.('change', schedule);
    observer.disconnect();
    doc.removeEventListener('load', loaded, true);
    if (frame) view.cancelAnimationFrame(frame);
  };
}

/** The tokens' names, as the Subject file mirrors them for the command line: names only, so a theme switch on the page does not rewrite the file. */
export function tokenNames(tokens: readonly ColorToken[]): string[] {
  return tokens.map((token) => token.name);
}
