// Current values in production (Ticket #20, docs/adr/0002): what a production page reads instead of the dev
// server's Subject file bridge. The store reads Subject files through `globalThis[Symbol.for(SUBJECT_FILES_KEY)]`
// (SubjectFileBridge); in production that is a read-only bridge over values taken from the same files:
// - bundled builds: put in at build time by dialstudio/vite and withDialKit (dialstudio/next) as
//   `process.env.DIALSTUDIO_VALUES`, which the bundler replaces with the text (./payload.ts);
// - the vanilla browser build without a dev server (a static host): read from the site's files at run time
//   (installSiteFiles).
// Only `values` and the `defaults` they were reconciled against travel: the same reconciliation as in development
// then gives the same values. Sections, labels and declarations stay behind.
import type { SubjectFile, SubjectFileBridge } from '../store/DialStore';
import { DEFAULT_WORK, FILE_KEY, STUDIO_DIR, SUBJECT_FILES_KEY } from '../writer/protocol';
import { valuesFileOf } from './payload';

type ValuesFile = Pick<SubjectFile, 'values' | 'defaults'>;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const valuesOf = (file: unknown) => valuesFileOf(file) as ValuesFile | null;

/** A bridge that only reads. Writes go nowhere: in production current values change only in the files. */
function readOnlyBridge(read: (subject: string) => SubjectFile | null): SubjectFileBridge {
  return { read, write() {}, subscribe: () => () => {} };
}

/** Install the bridge unless the page has one already (the dev server's, the proxy's). */
function install(bridge: SubjectFileBridge): void {
  const g = globalThis as Record<symbol, unknown>;
  g[Symbol.for(SUBJECT_FILES_KEY)] ??= bridge;
}

declare const process: { env: Record<string, string | undefined> };

/** Bundled production entries: the values the build put in, if it put any in (no plugin: the defaults). */
export function installBuiltValues(): void {
  let raw: string | undefined;
  // Written out in full so the bundler's define replaces it; without one, `process` may not exist at all.
  try { raw = process.env.DIALSTUDIO_VALUES; } catch {}
  if (typeof raw !== 'string') return;
  let files: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (!isRecord(parsed)) return;
    files = parsed;
  } catch {
    return;
  }
  install(readOnlyBridge((subject) => (Object.prototype.hasOwnProperty.call(files, subject) ? valuesOf(files[subject]) : null)));
}

/**
 * The vanilla browser build on a site no dev server serves: read `dialstudio/works/default/<subject>.json` from the
 * site when a Subject first registers. Synchronous, so the first values a page draws are the current ones; one
 * small same-origin request per Subject. The folder is at the site's root, or where the `<script>` that loaded the
 * build says with `data-dialstudio-root` (a site under a sub-path).
 */
export function installSiteFiles(rootUrl: string): void {
  const cache = new Map<string, ValuesFile | null>();
  install(readOnlyBridge((subject) => {
    if (cache.has(subject)) return cache.get(subject)!;
    let file: ValuesFile | null = null;
    // Only over HTTP: a page opened from disk (file://) cannot request its neighbours.
    if (FILE_KEY.test(subject) && typeof XMLHttpRequest === 'function' && /^https?:$/.test(new URL(rootUrl).protocol)) {
      try {
        const request = new XMLHttpRequest();
        request.open('GET', new URL(`${STUDIO_DIR}/works/${DEFAULT_WORK}/${subject}.json`, rootUrl).href, false);
        request.send();
        if (request.status === 200) file = valuesOf(JSON.parse(request.responseText));
      } catch {}
    }
    cache.set(subject, file);
    return file;
  }));
}
