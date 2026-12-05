// The showcase's light/dark switch. The page's own panel and timeline dock take the theme as a prop.
// In the workbench the sidebar belongs to the host page, which renders `theme="system"` and has no
// switch of its own yet, so from inside the stage (same origin, docs/adr/0004) the showcase sets the
// sidebar root's `data-theme` itself and overrides the host's chrome colours with a tagged style.
// Showcase only: nothing in src/ depends on this.
import { useEffect, useState } from 'react';
import type { DialTheme } from 'dialstudio';

const STORAGE_KEY = 'dialstudio-showcase-theme';
const HOST_STYLE_ID = 'dialstudio-showcase-theme';

export function readStoredTheme(): DialTheme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
  } catch {
    // Storage blocked: fall back to the system theme.
  }
  return 'system';
}

function storeTheme(theme: DialTheme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Not kept across reloads; the switch still works.
  }
}

/** The host document when this page is in a workbench's stage; null when opened directly. */
export function hostDocument(): Document | null {
  try {
    const frame = window.frameElement;
    return frame?.hasAttribute('data-dialstudio-stage') ? frame.ownerDocument : null;
  } catch {
    return null;
  }
}

// The host page's chrome (html.ts) follows prefers-color-scheme only; these pin it to the chosen theme.
const HOST_CHROME: Record<'light' | 'dark', string> = {
  dark: `
html, body { background: #111 !important; }
.dialstudio-sidebar { background: var(--dial-slate-900) !important; border-left-color: rgba(255,255,255,0.08) !important; color: rgba(255,255,255,0.85) !important; }
.dialstudio-sidebar-toggle { background: rgba(255,255,255,0.06) !important; color: rgba(255,255,255,0.7) !important; }`,
  light: `
html, body { background: #eee !important; }
.dialstudio-sidebar { background: var(--dial-slate-50) !important; border-left-color: rgba(0,0,0,0.08) !important; color: rgba(0,0,0,0.8) !important; }
.dialstudio-sidebar-toggle { background: rgba(0,0,0,0.05) !important; color: rgba(0,0,0,0.6) !important; }`,
};

function applyToHost(doc: Document, theme: DialTheme): void {
  for (const root of doc.querySelectorAll<HTMLElement>('.dialstudio-sidebar .dialkit-root')) {
    if (root.dataset.theme !== theme) root.dataset.theme = theme;
  }
  let style = doc.getElementById(HOST_STYLE_ID);
  if (theme === 'system') {
    style?.remove();
    return;
  }
  if (!style) {
    style = doc.createElement('style');
    style.id = HOST_STYLE_ID;
    doc.head.append(style);
  }
  style.textContent = HOST_CHROME[theme];
}

/** The chosen theme, kept across reloads and mirrored onto the workbench's sidebar. */
export function useShowcaseTheme(): [DialTheme, (theme: DialTheme) => void] {
  const [theme, setTheme] = useState<DialTheme>(readStoredTheme);

  useEffect(() => {
    storeTheme(theme);
    document.documentElement.dataset.theme = theme;
    const host = hostDocument();
    if (!host) return;
    applyToHost(host, theme);
    // The host remounts the sidebar after each stage load and React may re-render the root: reapply.
    const sidebar = host.querySelector('.dialstudio-sidebar') ?? host.body;
    const observer = new MutationObserver(() => applyToHost(host, theme));
    observer.observe(sidebar, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, [theme]);

  return [theme, setTheme];
}
