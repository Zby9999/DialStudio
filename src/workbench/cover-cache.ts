import type { StudioWork } from '../studio/types';

type Revision = { subject: string; page: string };
export type StudioRevisions = { scope: string; works?: StudioWork[]; revisions: Record<string, Revision> };
type Sources = [string, string][];
export type Picture = { src: string; aspect: number; sources: Sources };
type Entry = Picture & { id: string; revision: string; checksum: string };

export function identity(scope: string, id: string, revision: Revision) {
  // Increment when the renderer, viewport or encoding changes.
  return JSON.stringify([2, scope, id, revision.page, revision.subject, devicePixelRatio]);
}

// Resource Timing follows the URLs the browser actually resolved, including
// dynamic imports, CSS, fonts and fetched media. Unknown inputs prevent reuse.
export function sourcesFor(page: Document): Sources {
  const perf = page.defaultView!.performance;
  const navigation = perf.getEntriesByType('navigation');
  const resources = perf.getEntriesByType('resource');
  if (!navigation.length || resources.length >= 250 || page.querySelector('iframe')) return [];
  const sources = new Map<string, string>();
  for (const entry of [...navigation, ...resources] as PerformanceResourceTiming[]) {
    const url = new URL(entry.name);
    if (url.protocol === 'data:' || url.protocol === 'blob:') continue;
    if (url.origin !== location.origin) return [];
    if (url.pathname.includes('/__dialstudio/subjects/') || url.pathname.endsWith('/@vite/client') ||
        url.pathname.endsWith('/@id/__x00__virtual:dialkit/source-writer') ||
        (url.pathname.includes('/@fs/') && url.pathname.endsWith('/vite/dist/client/env.mjs'))) continue;
    const version = entry.serverTiming?.find(metric => metric.name === 'dialstudio')?.description;
    if (!version) return [];
    // The host resolves opaque proxy receipts and optimizer basenames. No
    // query string or absolute Vite workspace path belongs in IndexedDB.
    const path = /^proxy-[a-f0-9-]{36}$/.test(version) ? '/__dialstudio/sources/' + version
      : url.pathname.replace(/\/@fs\/.*\/node_modules\/\.vite\/deps\//, '/node_modules/.vite/deps/');
    if (path.includes('/@fs/') || (sources.has(path) && sources.get(path) !== version)) return [];
    sources.set(path, version);
  }
  return [...sources];
}

// Share validation of common resources only within a single lookup pass.
export function checkSources(signal: AbortSignal) {
  const checked = new Map<string, Promise<string | null>>();
  function current(path: string) {
    let result = checked.get(path);
    if (!result) {
      result = fetch(path, {
        method: 'HEAD', headers: { 'X-Dialstudio-Check': '1' }, cache: 'no-store', mode: 'same-origin',
        redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
      }).then(r => r.ok ? r.headers.get('Server-Timing') : null).catch(() => null);
      checked.set(path, result);
    }
    return result;
  }
  return async (sources: Sources) => {
    if (!sources.length) return 'unknown';
    const versions = await Promise.all(sources.map(([path]) => current(path)));
    if (versions.some((value, i) => value && value !== 'dialstudio;desc=' + sources[i][1])) return 'changed';
    return versions.every(Boolean) ? 'current' : 'unknown';
  };
}

async function checksum({ id, revision, src, aspect, sources }: Omit<Entry, 'checksum'>) {
  const bytes = new TextEncoder().encode(JSON.stringify([id, revision, aspect, sources]) + src);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).join('.');
}

// IndexedDB is disposable. A refused open, upgrade blocked in another tab,
// quota abort or malformed record must never prevent fresh page captures.
const database = (scope: string) => 'dialstudio-covers-' + scope;

export function clearCovers(scope: string) {
  try { indexedDB.deleteDatabase(database(scope)); } catch { /* Storage is optional. */ }
}

export async function openCovers(scope: string) {
  const db = await new Promise<IDBDatabase | undefined>(resolve => {
    let expired = false;
    const timer = setTimeout(() => { expired = true; resolve(undefined); }, 1000);
    const request = indexedDB.open(database(scope), 1);
    request.onupgradeneeded = () => request.result.createObjectStore('covers', { keyPath: 'id' });
    request.onerror = () => { clearTimeout(timer); resolve(undefined); };
    request.onsuccess = () => {
      clearTimeout(timer);
      const db = request.result;
      if (expired) return db.close();
      db.onversionchange = () => db.close();
      resolve(db);
    };
  }).catch(() => undefined);
  if (!db) return;
  function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
    return new Promise<T | undefined>(resolve => {
      const transaction = db!.transaction('covers', mode);
      const request = run(transaction.objectStore('covers'));
      const timer = setTimeout(() => resolve(undefined), 1500);
      transaction.oncomplete = () => { clearTimeout(timer); resolve(request.result); };
      transaction.onabort = () => { clearTimeout(timer); resolve(undefined); };
    }).catch(() => undefined);
  }
  return {
    close: () => db.close(),
    async read(works: StudioWork[]) {
      const ids = new Set(works.map(work => work.id));
      const rows: Entry[] = await transact('readonly', store => store.getAll()) ?? [];
      const entries = new Map<string, Entry>();
      for (const row of rows) {
        if (!ids.has(row?.id)) void transact('readwrite', store => store.delete(row?.id));
        else entries.set(row.id, row);
      }
      return async (id: string, revision: string) => {
        const row = entries.get(id);
        if (row?.revision !== revision || !Number.isFinite(row.aspect) || row.aspect <= 0 ||
            !Array.isArray(row.sources) || typeof row.src !== 'string' || !row.src.startsWith('data:image/jpeg;base64,')) return;
        if (typeof row.checksum === 'string' && row.checksum === await checksum(row).catch(() => null)) return row;
      };
    },
    async save(id: string, revision: string, picture: Picture) {
      const row = { id, revision, ...picture };
      const digest = await checksum(row).catch(() => undefined);
      if (digest) await transact('readwrite', store => store.put({ ...row, checksum: digest }));
    },
  };
}
