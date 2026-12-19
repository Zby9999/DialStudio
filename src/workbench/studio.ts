import { createMultiview, multiviewStyles, type MultiviewCover } from './multiview';
import { parseStageAspect } from './aspect';
import { WORKBENCH_PATH } from './protocol';
import { clearCovers, openCovers, checkSources, identity, type Picture, type StudioRevisions } from './cover-cache';
import { captureQueue } from './cover-queue';
import { workCover, type CaptureBatch } from './cover';
import type { StudioWork as Work } from '../studio/types';

type Mount = (work?: Work, back?: () => void) => () => void;

const studioStyles = `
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
      const scope = response.headers.get('X-Dialstudio-Scope');
      if (scope && !works.length) clearCovers(scope);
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
  // A visit stays pending across cancellations until its Cover is current.
  const pendingVisits = new Map<string, number>();
  let visitOrder = 0;
  const overview = createMultiview(doc, open);
  container.append(overview.element);

  const endpoint = base + WORKBENCH_PATH + '/subjects/revisions.json';
  const known = new Map<string, { revision: string; picture: Picture }>();
  async function refresh() {
    const { signal } = queue = new AbortController();
    function retry() {
      const timer = setTimeout(refresh, 1500);
      signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    }
    async function read(only?: string): Promise<StudioRevisions> {
      const response = await win.fetch(endpoint + (only ? '?only=' + encodeURIComponent(only) : ''), { signal, cache: 'no-store' });
      if (!response.ok) throw new Error('Could not check Cover revisions.');
      return response.json();
    }
    const latest = await read().catch(() => undefined);
    if (signal.aborted) return;
    if (!latest) return retry();
    if (JSON.stringify(latest.works) !== JSON.stringify(works)) {
      win.location.reload();
      return;
    }
    const cache = await openCovers(latest.scope);
    const lookup = await cache?.read(works);
    const matches = checkSources(signal);
    const jobs: number[] = [];
    await Promise.all(works.map(async ({ id }, i) => {
      const revision = identity(latest.scope, id, latest.revisions[id]);
      const existing = known.get(id);
      const picture = existing?.revision === revision ? existing.picture : await lookup?.(id, revision);
      // A first registration can change the Subject revision while an
      // imported stylesheet is changing too. Let the host reconcile the
      // last known sources before opening a replacement preview.
      const sources = picture?.sources ?? existing?.picture.sources;
      const current = sources && await matches(sources) === 'current';
      if (picture && current) {
        if (signal.aborted) return;
        known.set(id, { revision, picture });
        covers[i].src = picture.src;
        covers[i].aspect = picture.aspect;
        pendingVisits.delete(id);
      } else jobs.push(i);
    }));
    if (signal.aborted) return cache?.close();
    overview.update(covers);
    let incomplete = false;
    const batch: CaptureBatch = new Map();
    const render = async (i: number, release: () => void) => {
      const { id } = works[i];
      try {
        const result = await workCover(doc, works[i], signal, batch, release);
        if (signal.aborted) return;
        if (!result) {
          incomplete = true;
          return;
        }
        const { revision: subject, reusable, ...picture } = result;
        const [refreshed, status] = await Promise.all([
          read(id).catch(() => undefined),
          checkSources(signal)(picture.sources),
        ]);
        const now = refreshed?.revisions[id];
        if (!refreshed || !now || latest.scope !== refreshed.scope || latest.revisions[id].page !== now.page ||
            (subject && subject !== now.subject) || status === 'changed') {
          incomplete = true;
          return;
        }
        if (signal.aborted) return;
        if (reusable && subject && status === 'current') {
          const revision = identity(latest.scope, id, now);
          known.set(id, { revision, picture });
          await cache?.save(id, revision, picture);
        }
        if (signal.aborted) return;
        pendingVisits.delete(id);
        covers[i].src = picture.src;
        covers[i].aspect = picture.aspect;
        overview.update(covers);
      } catch (error) {
        if (!signal.aborted) console.warn('[mallestudio] Could not capture ' + works[i].title, error);
      }
    };
    await captureQueue(jobs, signal,
      i => pendingVisits.get(works[i].id) ?? 0,
      i => overview.distance(works[i].id), render);
    cache?.close();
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
      void refresh();
    }
  }
  win.addEventListener('popstate', route);
  route();
}
