// Shared by both development hosts. A directory has one publication queue,
// watcher baseline and command inbox even when many pages open the same Work.
import type { ServerResponse } from 'node:http';
import { loadStudio, workDirectory } from '../studio/manifest';
import { DEFAULT_WORK, FILE_KEY } from '../writer/protocol';
import { createSubjectFiles, watchReplacements, type SubjectFiles } from './subject-files';

type Watch = (files: SubjectFiles, report: (file: string) => void) => () => void;
type SyncNotice = { resync: true; to?: string };
type Publication = { subject: string; text: string | null; writtenAt?: number | null; commandId?: string; from?: string | null };
type Notify = (work: string, change: (Publication & { implicitOnly?: true }) | SyncNotice | null) => void;
export type StudioHost = ReturnType<typeof createStudioHost>;

export function createStudioHost(root: string, watch: Watch, notify: Notify) {
  const active = new Map<string, {
    files: SubjectFiles;
    connect: () => () => void;
    disconnect?: () => void;
    stop: () => void;
  }>();
  let clients = 0;

  function listed(work: string) {
    return loadStudio(root, { required: true }).works.some(entry => entry.id === work);
  }

  // A direct page still follows default even if a Studio no longer lists
  // it. Named frames take both watcher and live page edits only while listed.
  function publish(work: string, change: Publication | null) {
    if (!change || (work === DEFAULT_WORK && !namedDefault)) return notify(work, change);
    let authorized = false;
    try { authorized = listed(work); }
    catch { notify(work, { resync: true }); }
    if (authorized) notify(work, change);
    else if (work === DEFAULT_WORK) notify(work, { ...change, implicitOnly: true });
  }

  let namedDefault = false;
  function select(work: unknown, { live = true, named = false } = {}) {
    if (typeof work !== 'string') return;
    // Recheck even a known Work. A manifest edit can withdraw it, or a
    // directory can be replaced by a link while its page is still open.
    if ((named || work !== DEFAULT_WORK) && !listed(work)) return;
    if (named && work === DEFAULT_WORK) namedDefault = true;
    workDirectory(root, work);
    const existing = active.get(work);
    if (existing) return existing.files;
    const files = createSubjectFiles(root, work);
    // A capture needs a snapshot only. Open the watcher and command inbox
    // when a live page sends its first sync or write.
    if (!live) return files;
    const changes = watchReplacements(files, change => publish(work, change));
    const stop = watch(files, changes.report);
    active.set(work, { files, stop, connect: changes.connect, disconnect: clients ? changes.connect() : undefined });
    return files;
  }

  return {
    publish,
    connect() {
      if (++clients === 1) for (const entry of active.values()) entry.disconnect = entry.connect();
      return () => {
        if (--clients) return;
        for (const entry of active.values()) {
          entry.disconnect?.();
          entry.disconnect = undefined;
        }
      };
    },
    close() {
      for (const entry of active.values()) {
        entry.disconnect?.();
        entry.stop();
      }
      active.clear();
    },
    forMessage(data: unknown) {
      if (!data || typeof data !== 'object' || !('work' in data)) return;
      try {
        return select(data.work, { named: 'named' in data && data.named === true });
      } catch {
        // A partial manifest is not a permanent refusal. The sender still
        // holds its unsaved values and can reconcile when validation succeeds.
        if (typeof data.work === 'string' && FILE_KEY.test(data.work) && 'from' in data && typeof data.from === 'string') {
          notify(data.work, { resync: true, to: data.from });
        }
        return;
      }
    },
    defaults() {
      try { return select(DEFAULT_WORK)?.read() ?? {}; } catch { return {}; }
    },
    /** GET/HEAD under the workbench prefix. Only a named frame needs a
     * separate initial read. Use the same ordered snapshot as a reconnect. */
    serve(name: string, method: string, res: ServerResponse) {
      if (name !== 'studio.json' && !name.startsWith('subjects/')) return false;
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(method === 'HEAD' ? undefined : JSON.stringify(body));
      };
      const fail = (error: unknown) => send(500, { error: error instanceof Error ? error.message : String(error) });
      try {
        if (name === 'studio.json') send(200, loadStudio(root));
        else {
          const files = select(name.slice('subjects/'.length), { live: false, named: true });
          if (!files) send(404, { error: 'Unknown Work' });
          else files.snapshot().then(snapshot => send(200, snapshot), fail);
        }
      } catch (error) { fail(error); }
      return true;
    },
  };
}
