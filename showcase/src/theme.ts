// The showcase's light/dark switch. The page's own panel and timeline dock take the theme as a prop.
// In the workbench the sidebar belongs to the host page, which renders `theme="system"` and has no
// switch of its own yet, so from inside the stage (same origin, docs/adr/0004) the showcase sets the
// sidebar root's `data-theme` itself, and `data-theme` on the host's <html> for its chrome (theme.css, `.dialstudio-host`).
// Showcase only: nothing in src/ depends on this.
import { useEffect, useState } from 'react';
import type { DialTheme } from 'dialstudio';

const STORAGE_KEY = 'dialstudio-showcase-theme';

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

function applyToHost(doc: Document, theme: DialTheme): void {
  for (const root of doc.querySelectorAll<HTMLElement>('.dialstudio-sidebar .dialkit-root')) {
    if (root.dataset.theme !== theme) root.dataset.theme = theme;
  }
  // The host page's own chrome (theme.css, `.dialstudio-host`) follows the system unless <html> says otherwise.
  const html = doc.documentElement;
  if (theme === 'system') delete html.dataset.theme;
  else html.dataset.theme = theme;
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
