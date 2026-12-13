import { createMultiview, multiviewStyles, type MultiviewCover } from './multiview';
import { parseStageAspect } from './aspect';
import { WORKBENCH_PATH } from './protocol';
import { workCover } from './cover';
import type { StudioWork as Work } from '../studio/types';

type Mount = (work?: Work, back?: () => void) => () => void;

const studioStyles = `
.dialstudio-capture {
  position: fixed; top: 0; left: 0; opacity: 0; z-index: -1; border: none; pointer-events: none;
}
.dialstudio-multiview[hidden] { display: none; }
.dialstudio-studio-error { margin: auto; max-width: 42em; color: var(--dial-text-primary); font: 14px/1.6 var(--dial-font-ui); }
`;

/** The overview survives stage changes. Only the active Work has a writable iframe. */
export async function mountStudio(container: HTMLElement, base: string, mount: Mount) {
  const doc = container.ownerDocument;
  const win = doc.defaultView!;
  const style = doc.createElement('style');
  style.textContent = multiviewStyles + studioStyles;
  doc.head.append(style);
  const requested = new URL(win.location.href).searchParams.get('work');
  const query = requested === null ? '' : '?work=' + encodeURIComponent(requested);
  const report = doc.createElement('p');
  report.className = 'dialkit-root dialstudio-studio-error';
  report.setAttribute('role', 'alert');
  let works: Work[] = [];
  while (container.isConnected) {
    try {
      const response = await win.fetch(`${base}${WORKBENCH_PATH}/studio.json${query}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.works)) throw new Error(data.error || 'Invalid Studio manifest.');
      works = data.works;
      report.remove();
      break;
    } catch (error) {
      report.textContent = (error instanceof Error ? error.message : String(error)) + ' Retrying…';
      container.append(report);
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
  }
  if (!container.isConnected) return;
  if (!works.length && requested === null) {
    mount();
    return;
  }
  const covers: MultiviewCover[] = works.map(({ id, title, aspect }) => ({ id, title, aspect: parseStageAspect(aspect) ?? 16 / 10 }));
  let current: string | undefined;
  let close: (() => void) | undefined;
  let queue: AbortController | undefined;
  const revisions = new Map<string, string>();
  // A visit stays pending across cancellations until its Cover is current.
  const pendingVisits = new Map<string, number>();
  let visitOrder = 0;
  const overview = createMultiview(doc, open);
  container.append(overview.element);

  async function refresh(previous?: string) {
    const { signal } = queue = new AbortController();
    function retry() {
      const timer = setTimeout(() => refresh(previous), 1500);
      signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    }
    // Compare against the revision actually captured. Cancelling a render
    // never acknowledges it, even across several quick trips to the stage.
    if (previous && revisions.size) {
      try {
        const response = await win.fetch(`${base}${WORKBENCH_PATH}/subjects/revisions.json`, { signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Could not check Cover revisions.');
        const latest = await response.json();
        if (signal.aborted) return;
        for (const [id, revision] of revisions) {
          if (latest[id] !== revision) revisions.delete(id);
          else pendingVisits.delete(id);
        }
      } catch {
        if (!signal.aborted) retry();
        return;
      }
    }
    const jobs = works.map((_, i) => i).filter(i => !revisions.has(works[i].id));
    // Most recent visits first, then stale Covers, then unseen Works.
    const priority = (i: number) => pendingVisits.get(works[i].id) ?? (covers[i].src ? 0 : -1);
    jobs.sort((a, b) => priority(b) - priority(a));
    let incomplete = false;
    async function next() {
      while (jobs.length && !signal.aborted) {
        const i = jobs.shift()!;
        try {
          const result = await workCover(doc, works[i], signal);
          if (signal.aborted) return;
          if (!result) {
            incomplete = true;
            continue;
          }
          const { revision, ...cover } = result;
          if (revision) revisions.set(works[i].id, revision);
          pendingVisits.delete(works[i].id);
          Object.assign(covers[i], cover);
          overview.update(covers);
        } catch (error) {
          if (!signal.aborted) console.warn('[dialstudio] Could not capture ' + works[i].title, error);
        }
      }
    }
    await Promise.all([next(), next()]);
    if (incomplete && !signal.aborted) retry();
  }

  // The iframe shares the browser's history stack. Target the host entry
  // explicitly, so even a fragment link in the Work cannot consume Back.
  const navigation = (win as Window & { navigation?: {
    currentEntry: { key: string };
    traverseTo(key: string): { committed: Promise<unknown> };
  } }).navigation;

  function open(id: string) {
    const url = new URL(win.location.href);
    url.searchParams.delete('page');
    url.searchParams.set('work', id);
    win.history.pushState({ multiviewKey: navigation?.currentEntry.key }, '', url);
    route();
  }

  function back() {
    const key = win.history.state?.multiviewKey;
    if (key && navigation) {
      void navigation.traverseTo(key).committed.catch(showOverview);
    } else showOverview();
  }

  // A deep link has no preceding Multiview entry. Older browsers also use
  // this path because they cannot target a specific history entry.
  function showOverview() {
    const url = new URL(win.location.href);
    url.searchParams.delete('work');
    url.searchParams.delete('page');
    win.history.replaceState(null, '', url);
    route();
  }

  function route() {
    const url = new URL(win.location.href);
    const id = url.searchParams.get('work');
    const work = works.find(entry => entry.id === id);
    report.remove();
    const previous = current;
    queue?.abort();
    close?.();
    close = undefined;
    current = work?.id;
    if (work) {
      overview.hide();
      close = mount(work, back);
    } else {
      if (id !== null) {
        overview.hide();
        report.textContent = 'Unknown Work. Check dialstudio/studio.json.';
        container.append(report);
        return;
      }
      overview.update(covers);
      overview.show(previous);
      if (previous) pendingVisits.set(previous, ++visitOrder);
      void refresh(previous);
    }
  }
  win.addEventListener('popstate', route);
  route();
}
