// Which control the user has in hand, and a short flash on a control whose value came from elsewhere
// (an agent's `mallestudio set`). Every control row is wrapped in `.dialkit-control` carrying
// `data-dial-panel` and `data-dial-path` (both renderers); this module works on those attributes, once per
// document, for every root on it.
import { DialStore } from './store/DialStore';

/** How long a control stays highlighted after a value arrives from elsewhere. */
export const FLASH_MS = 900;
export const FLASH_ATTRIBUTE = 'data-dial-flash';

const watched = new Map<Document, { count: number; stop: () => void }>();

/** The row wrapper's attributes for one control. */
export function controlAttributes(panelId: string, path: string): Record<string, string> {
  return { 'data-dial-panel': panelId, 'data-dial-path': path };
}

/** Start watching `doc` (counted: every root calls this and the returned stop). */
export function watchControlPresence(doc: Document = document): () => void {
  const entry = watched.get(doc);
  if (entry) entry.count++;
  else watched.set(doc, { count: 1, stop: start(doc) });
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    const current = watched.get(doc);
    if (!current || --current.count > 0) return;
    watched.delete(doc);
    current.stop();
  };
}

function start(doc: Document): () => void {
  const view = doc.defaultView ?? window;
  const releases = new Set<() => void>();
  const releaseAll = () => {
    for (const release of releases) release();
    releases.clear();
  };
  const onPointerDown = (event: PointerEvent) => {
    const row = (event.target as Element | null)?.closest?.('[data-dial-path]');
    const panelId = row?.getAttribute('data-dial-panel');
    const path = row?.getAttribute('data-dial-path');
    if (panelId && path) releases.add(DialStore.holdControl(panelId, path));
  };
  doc.addEventListener('pointerdown', onPointerDown, true);
  view.addEventListener('pointerup', releaseAll, true);
  view.addEventListener('pointercancel', releaseAll, true);
  view.addEventListener('blur', releaseAll);

  const timers = new Map<Element, ReturnType<typeof setTimeout>>();
  const stopFlashing = DialStore.subscribeExternalChanges((panelId, paths) => {
    const wanted = new Set(paths);
    for (const row of doc.querySelectorAll('[data-dial-path]')) {
      if (row.getAttribute('data-dial-panel') !== panelId || !wanted.has(row.getAttribute('data-dial-path') ?? '')) continue;
      // Restart the animation when a new value lands mid-flash.
      row.removeAttribute(FLASH_ATTRIBUTE);
      void (row as HTMLElement).offsetWidth;
      row.setAttribute(FLASH_ATTRIBUTE, '');
      clearTimeout(timers.get(row));
      timers.set(row, setTimeout(() => {
        row.removeAttribute(FLASH_ATTRIBUTE);
        timers.delete(row);
      }, FLASH_MS));
    }
  });

  return () => {
    doc.removeEventListener('pointerdown', onPointerDown, true);
    view.removeEventListener('pointerup', releaseAll, true);
    view.removeEventListener('pointercancel', releaseAll, true);
    view.removeEventListener('blur', releaseAll);
    releaseAll();
    stopFlashing();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  };
}
