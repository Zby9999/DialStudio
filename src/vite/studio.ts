// Shared by both development hosts. A directory has one publication queue,
// watcher baseline and command inbox even when many pages open the same Work.
import { realpathSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { loadStudio, workDirectory } from '../studio/manifest';
import { DEFAULT_WORK, FILE_KEY, VALUE_HISTORY_LIMIT } from '../writer/protocol';
import { createSubjectFiles, watchReplacements, seedOf, type SeedPublication, type SubjectFiles, type SubjectSnapshot } from './subject-files';

type Watch = (files: SubjectFiles, report: (file: string) => void) => () => void;
type SyncNotice = { resync: true; to?: string };
type Publication = { subject: string; text: string | null; writtenAt?: number | null; commandId?: string; from?: string | null };
type Delivery = Publication | (SeedPublication & { from?: string | null });
type Step = Exclude<Delivery, { files: SubjectSnapshot }>;
type Pending = { baseline: Map<string, Publication>; steps: Step[] };
const entries = (step: Step) => 'changes' in step ? step.changes : [step];
const asChanges = (items: Iterable<Publication>) =>
  Array.from(items, item => ({ ...item, writtenAt: item.writtenAt ?? null }));
type Notify = (work: string, change: (Delivery & { implicitOnly?: true; namedOnly?: true }) | SyncNotice | null) => void;
export type StudioHost = ReturnType<typeof createStudioHost>;

// Fingerprint the same ordered snapshot that supplied the preview's first render.
// Comparing content also catches replacements with an identical modification time.
function revision(snapshot: SubjectSnapshot) {
  const values = Object.keys(snapshot).sort().map(key => [key, snapshot[key].text]);
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

export function createStudioHost(root: string, watch: Watch, notify: Notify, served?: string | null) {
  const scope = createHash('sha256').update(JSON.stringify([realpathSync(root), served])).digest('hex');
  // A Vite restart can change transforms even if its source files did not change.
  const transforms = served ? '' : randomUUID();
  const active = new Map<string, {
    files: SubjectFiles;
    connect: () => () => void;
    disconnect?: () => void;
    stop: () => void;
  }>();
  let clients = 0;

  // The implicit default remains writable even if the manifest disappears.
  // Hold its named delivery separately so revalidation keeps command boundaries.
  const queued = new Map<string, Pending>();
  function hold(work: string, change: Delivery) {
    // A refusal carries the same snapshot a reconnect will request.
    if ('files' in change) return;
    let pending = queued.get(work);
    if (!pending) {
      pending = { baseline: new Map(), steps: [] };
      queued.set(work, pending);
    }
    const { steps, baseline } = pending;
    const last = steps.at(-1);
    if (change.commandId && last?.commandId === change.commandId) {
      const latest = new Map(entries(last).map(item => [item.subject, item]));
      for (const item of entries(change)) latest.set(item.subject, item);
      steps[steps.length - 1] = { changes: asChanges(latest.values()), commandId: change.commandId, from: change.from };
    } else steps.push(change);
    if (steps.length > VALUE_HISTORY_LIMIT) {
      for (const earlier of entries(steps.shift()!)) baseline.set(earlier.subject, earlier);
    }
  }
  const namedReaders = new Set<string>();
  function checkMembershipAndReplay(work: string) {
    const authorized = loadStudio(root, { required: true }).works.some(entry => entry.id === work);
    const held = queued.get(work);
    if (held) {
      queued.delete(work);
      if (authorized) {
        const replay = (change: Delivery) => notify(work, { ...change, namedOnly: true });
        if (held.baseline.size) replay({ changes: asChanges(held.baseline.values()), commandId: 'baseline' });
        held.steps.forEach(replay);
      }
    }
    return authorized;
  }

  function publish(work: string, change: Delivery | null) {
    if (!change) return notify(work, null);
    // Never send an implicit default update to an explicit frame until the
    // current manifest authorizes it, including just after a server restart.
    if (namedReaders.has(work)) {
      try {
        if (checkMembershipAndReplay(work)) return notify(work, change);
      } catch {
        hold(work, change);
        notify(work, { resync: true });
      }
    }
    if (work === DEFAULT_WORK) notify(work, { ...change, implicitOnly: true });
  }

  function select(work: unknown, { live = true, named = false } = {}) {
    if (typeof work !== 'string') return;
    // Recheck even a known Work. A manifest edit can withdraw it, or a
    // directory can be replaced by a link while its page is still open.
    if ((named || work !== DEFAULT_WORK) && !checkMembershipAndReplay(work)) return;
    if (live && (named || work !== DEFAULT_WORK)) namedReaders.add(work);
    workDirectory(root, work);
    const existing = active.get(work);
    if (existing) return existing.files;
    const files = createSubjectFiles(root, work);
    // A capture needs a snapshot only. Open the watcher and command inbox
    // when a live page sends its first sync or write.
    if (!live) return files;
    const changes = watchReplacements(files, change => publish(work, change), (changes, commandId) => {
      // Complete each command before draining the next one, even when a
      // sibling was written before the Subject containing the Seed.
      if (changes.some(change => seedOf(change.text))) publish(work, { changes, commandId });
      else for (const change of changes) publish(work, change);
    });
    const stop = watch(files, changes.report);
    active.set(work, { files, stop, connect: changes.connect, disconnect: clients ? changes.connect() : undefined });
    return files;
  }

  // One request on return, no live readers or watcher per Cover. Reuse the
  // publication queue of a Work that is open elsewhere.
  async function coverRevisions(only?: string | null) {
    const { works } = loadStudio(root);
    const revisions = await Promise.all(works.filter(work => !only || work.id === only).map(async ({ id, url, aspect }) => {
      const files = active.get(id)?.files ?? createSubjectFiles(root, id);
      return [id, {
        subject: revision(await files.snapshot()),
        page: createHash('sha256').update(JSON.stringify([url, aspect, transforms])).digest('hex'),
      }];
    }));
    return { scope, works: only ? undefined : works, revisions: Object.fromEntries(revisions) };
  }

  return {
    publish,
    connect() {
      if (++clients === 1) for (const entry of active.values()) entry.disconnect = entry.connect();
      return () => {
        if (--clients) return;
        queued.clear();
        namedReaders.clear();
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
      queued.clear();
      namedReaders.clear();
    },
    forMessage(data: unknown) {
      if (!data || typeof data !== 'object' || !('work' in data)) return;
      const { work } = data;
      if (typeof work !== 'string' || !FILE_KEY.test(work)) return;
      const named = work !== DEFAULT_WORK || ('named' in data && data.named === true);
      const retry = () => {
        if ('from' in data && typeof data.from === 'string') notify(work, { resync: true, to: data.from });
      };
      const recheck = () => {
        let allowed;
        try { allowed = checkMembershipAndReplay(work); }
        catch (error) { retry(); throw error; }
        if (!allowed) throw new Error('the Work is no longer listed');
      };
      try {
        const files = select(work, { named });
        if (!files || !named) return files;
        // The membership observed when a request enters the queue can change
        // while a writer owns the guard. Check again inside the publication.
        return {
          ...files,
          write(subject, text, base) { return files.write(subject, text, base, recheck); },
          writeSeeded(write) { return files.writeSeeded(write, recheck); },
          async snapshot() {
            const snapshot = await files.snapshot();
            recheck();
            return snapshot;
          },
        } satisfies SubjectFiles;
      } catch {
        retry();
        return;
      }
    },
    defaults() {
      try { return select(DEFAULT_WORK)?.read() ?? {}; } catch { return {}; }
    },
    /** GET/HEAD under the workbench prefix. Only a named frame needs a
     * separate initial read. Use the same ordered snapshot as a reconnect. */
    serve(name: string, method: string, res: ServerResponse, { selected, only }: { selected?: boolean; only?: string | null } = {}) {
      if (name !== 'studio.json' && !name.startsWith('subjects/')) return false;
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(method === 'HEAD' ? undefined : JSON.stringify(body));
      };
      const fail = (error: unknown) => send(500, { error: error instanceof Error ? error.message : String(error) });
      try {
        if (name === 'studio.json') {
          res.setHeader('X-Dialstudio-Scope', scope);
          send(200, loadStudio(root, { required: selected }));
        } else if (name === 'subjects/revisions.json') coverRevisions(only).then(body => send(200, body), fail);
        else {
          const files = select(name.slice('subjects/'.length), { live: false, named: true });
          if (!files) send(404, { error: 'Unknown Work' });
          else files.snapshot().then(snapshot => {
            if (!checkMembershipAndReplay(files.work)) return send(404, { error: 'Unknown Work' });
            res.setHeader('X-Dialstudio-Revision', revision(snapshot));
            send(200, snapshot);
          }).catch(fail);
        }
      } catch (error) { fail(error); }
      return true;
    },
  };
}
