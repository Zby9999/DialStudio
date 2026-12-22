import { WORKBENCH_PATH } from '../workbench/protocol';
import {
  DEFAULT_WORK,
  FILE_KEY,
  SOURCE_WRITER_EVENT,
  SOURCE_WRITER_KEY,
  SUBJECT_CHANGED_EVENT,
  SUBJECT_FILES_KEY,
  SUBJECT_SNAPSHOT_EVENT,
  SUBJECT_SYNC_EVENT,
  SUBJECT_WRITE_EVENT,
} from '../writer/protocol';

export const APPLY_EVENT = 'dialkit:apply';
export const RESULT_EVENT = 'dialkit:apply-result';
const TIMEOUT_MS = 20_000;
/** At most one write per Subject in this window while values keep changing (a drag); the last values always go. */
export const WRITE_INTERVAL_MS = 200;

/**
 * The browser half of the dev server. It talks over Vite's own HMR socket and
 * imports nothing: DialKit finds it through globals, whichever loads first. What
 * the socket guarantees is limited: from Vite 5.4.12 / 6.0.9 a browser connection
 * must carry the page's token (so other websites cannot connect), but a client
 * that sends no Origin header (any program on the network, with `vite --host`)
 * needs none. The plugin refuses older Vite versions and, by default, any request
 * whose peer is not this machine.
 *
 * Two parts:
 * - The Subject file bridge: initial values before any panel registers, writes
 *   coalesced per Subject and changes on disk pushed back. A capture only reads.
 * - The source writer for Save changes (unless `save` is off).
 */
// A classic script may register a Subject before the first type=module
// script runs. Initialize its bridge now and attach the module's HMR
// transport in order once Vite makes it available.
const EARLY = "Symbol.for('dialstudio.connectVite')";

export function classicClientCode(subjects: Record<string, string>, base: string): string {
  return `(() => {
  const waiting = [];
  let transport;
  const channel = {};
  for (const method of ['on', 'send', 'ready']) {
    channel[method] = (...args) => {
      if (transport) transport[method](...args);
      else waiting.push(() => transport[method](...args));
    };
  }
  globalThis[${EARLY}] = client => {
    transport = client;
    for (const attach of waiting.splice(0)) attach();
  };
${subjectBridgeCode(subjects, base)}
})();`;
}

export function clientCode({ save, subjects, base }: { save: boolean; subjects: Record<string, string>; base: string }): string {
  return `const hot = import.meta.hot;
if (hot && typeof window !== 'undefined') {
  // Vite's client holds back what is sent before its socket opens and sends it once open, so the files are asked
  // for once, as soon as the socket is there. Vite reloads the page when the server comes back after a restart.
  const channel = { send: (event, data) => hot.send(event, data), on: (event, listener) => hot.on(event, listener), ready: (listener) => listener() };
  const early = globalThis[${EARLY}];
  if (early) {
    delete globalThis[${EARLY}];
    early(channel);
  } else {
${subjectBridgeCode(subjects, base)}
  }
${save ? `  if (!globalThis[Symbol.for(${JSON.stringify(SUBJECT_FILES_KEY)})]?.readOnly) {
${writerCode}
  }` : ''}
}
`;
}

/** Embedded in a script: JSON whose `<` cannot close the script element it sits in (the proxy inlines it in HTML). */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/**
 * The Subject file bridge, as script text for the page. It expects `channel` in scope: `send(event, data)` to the
 * dev server, `on(event, listener)` for what the server broadcasts, and `ready(listener)`, called each time the
 * channel connects (once it can both send and hear). Vite's HMR socket is one; the dev proxy for
 * Next.js and bundler-free sites (src/proxy) gives another over HTTP. Messages and their order are the same.
 */
export function subjectBridgeCode(subjects: Record<string, string>, base = '/'): string {
  const path = base + WORKBENCH_PATH + '/subjects/';
  return `(() => {
  const FILES = Symbol.for(${JSON.stringify(SUBJECT_FILES_KEY)});
  // Capture once. A stage can already name its next Work when pagehide flushes this one.
  let frame;
  try { frame = window.frameElement; } catch { /* cross-origin parent */ }
  const selected = frame?.getAttribute('data-dialstudio-work');
  const work = selected ?? ${JSON.stringify(DEFAULT_WORK)};
  const identity = selected == null ? { work } : { work, named: true };
  const preview = frame?.hasAttribute('data-dialstudio-preview');
  const initial = () => {
    frame?.removeAttribute('data-dialstudio-snapshot');
    if (selected == null) return Object.entries(${scriptJson(subjects)});
    // Read before registration even if another Work uses the same page.
    if (!${FILE_KEY}.test(work)) return null;
    const url = new URL(${scriptJson(path)} + work, window.location.origin);
    const entries = files => {
      if (!files || Array.isArray(files) || typeof files !== 'object') throw new Error('Invalid Work snapshot');
      return Object.entries(files).map(([key, file]) => {
        // Incomplete files are present. An empty registration could overwrite
        // recovered tuning with defaults, so wait for a complete first read.
        if (typeof file?.text !== 'string' || !JSON.parse(file.text)?.values) throw new Error('Invalid Subject snapshot');
        return [key, file.text];
      });
    };
    const withdrawn = () => {
      frame.dataset.dialstudioSnapshot = 'withdrawn';
      return null;
    };
    try {
      const request = new XMLHttpRequest();
      request.open('GET', url, false);
      request.send();
      if (request.status === 404) return withdrawn();
      if (request.status === 200) {
        const files = entries(JSON.parse(request.responseText));
        if (preview) {
          frame.dataset.dialstudioRevision = request.getResponseHeader('X-Dialstudio-Revision');
          // Worker imports and fetches have their own Resource Timing buffer.
          // Show the drawing, but never reuse an unverifiable preview.
          for (const name of ['Worker', 'SharedWorker']) {
            if (typeof window[name] !== 'function') continue;
            window[name] = new Proxy(window[name], {
              construct(target, args, ctor) {
                frame.dataset.dialstudioWorker = '';
                return Reflect.construct(target, args, ctor);
              },
            });
          }
        }
        return files;
      }
    } catch {}
    frame.dataset.dialstudioSnapshot = 'retrying';
    // Keep navigation available. The message belongs only to this stage and
    // never appears in a Cover. A recovered page registers from disk afresh.
    let report;
    if (!preview) {
      const show = () => {
        if (frame.dataset.dialstudioSnapshot !== 'retrying') return;
        report = document.createElement('dialog');
        report.setAttribute('role', 'alertdialog');
        // A stage can host a light page without loading workbench styles.
        report.style.colorScheme = 'dark';
        report.textContent = 'Could not load Work "' + work + '". Retrying…';
        document.body.append(report);
        report.showModal();
      };
      if (document.body) show();
      else document.addEventListener('DOMContentLoaded', show, { once: true });
    }
    const retry = async () => {
      if (!frame.isConnected || frame.contentWindow !== window) return;
      try {
        const response = await fetch(url, { cache: 'no-store' });
        if (response.status === 404) {
          withdrawn();
          if (report) {
            report.close();
            report.textContent = 'Work "' + work + '" is no longer in this Studio.';
            report.show();
          }
          return;
        }
        if (response.ok) {
          entries(await response.json());
          return window.location.reload();
        }
      } catch {}
      setTimeout(retry, 1500);
    };
    setTimeout(retry, 500);
    return null;
  };
  const embedded = initial();
  if (embedded === null || preview) {
    const snapshot = new Map(embedded);
    globalThis[FILES] ??= {
      readOnly: true,
      read(subject) { return snapshot.has(subject) ? JSON.parse(snapshot.get(subject)) : null; },
      write() {},
      subscribe() { return () => {}; },
    };
    return;
  }
  // This page, so the changes it made itself are not taken back from the server, even an older one mid-drag.
  const page = Math.random().toString(36).slice(2);
  // Compact JSON of each Subject file: the page's own version, which may be ahead of the disk.
  const texts = new Map(embedded);
  // What the disk holds as far as this page knows: what it read, a write of its own the server confirmed, or a
  // change from elsewhere. Controls whose value differs from it are this page's changes not yet on disk.
  const disk = new Map(embedded);
  // What the disk will hold once this page's writes in flight land: each write names it as its base, and the
  // server refuses a write whose base is not what the disk holds (someone else wrote in between).
  const expected = new Map(embedded);
  // External observations can change the expected base while a real write
  // from this page is still in flight. Remember which one was sent last.
  const lastSent = new Map();
  const retried = new Set();
  const pending = new Map();
  const listeners = new Set();
  const batchListeners = new Set();
  // Keep the hot path for a Work without Seeds independent of its file count.
  const seedSubjects = new Set();
  const inspect = (subject, text) => {
    if (text?.includes('"seed"')) seedSubjects.add(subject);
  };
  for (const [subject, text] of embedded) inspect(subject, text);
  const seeds = files => {
    const choice = [];
    for (const subject of [...seedSubjects].sort()) {
      if (!files.has(subject)) continue;
      const { declared, values } = JSON.parse(files.get(subject));
      for (const [key, control] of Object.entries(declared?.controls ?? {})) {
        if (control?.type === 'seed') choice.push([subject, key, values[key]]);
      }
    }
    return JSON.stringify(choice);
  };
  let gesture;
  let timer = null;
  const flush = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (!pending.size) return;
    const baseSeeds = seeds(expected);
    const nextSeeds = seeds(texts);
    // Include the bases of unchanged siblings on a switch. Another tab
    // may have edited one since the store computed the target values.
    const edits = Array.from(baseSeeds === nextSeeds ? pending : texts, ([subject, text]) => ({
      subject, text, base: expected.get(subject) ?? null,
    }));
    if (baseSeeds !== '[]' || nextSeeds !== '[]') {
      channel.send(${JSON.stringify(SUBJECT_WRITE_EVENT)}, { ...identity, from: page, gesture, seeds: baseSeeds, edits });
    } else {
      for (const edit of edits) channel.send(${JSON.stringify(SUBJECT_WRITE_EVENT)}, { ...identity, from: page, gesture, ...edit });
    }
    for (const { subject, text } of edits) {
      expected.set(subject, text);
      lastSent.set(subject, text);
    }
    pending.clear();
  };
  const schedule = (subject, text) => {
    pending.set(subject, text);
    if (timer === null) timer = setTimeout(flush, ${WRITE_INTERVAL_MS});
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // Theirs, with this page's own changes not yet on disk laid over it, control by control. The page owns only
  // values, defaults, declared and retired; everything else (the structure: Sections, labels, hints) is theirs, since
  // the page only writes back what it read.
  const merge = (subject, theirs, selecting) => {
    const mineText = texts.get(subject);
    if (mineText === undefined || (!selecting && mineText === disk.get(subject))) return theirs;
    const mine = JSON.parse(mineText);
    const base = disk.has(subject) ? JSON.parse(disk.get(subject)) : { values: {} };
    // Entry by entry: theirs, with the entries this page changed laid over it, and those it removed removed. A value
    // this page dropped (its control is no longer declared, Ticket #6) stays dropped; a retired value this page
    // took back (issue #74) stays taken back, and one an agent discarded stays discarded.
    const entries = (key) => {
      const merged = { ...(theirs[key] ?? {}) };
      const mineEntries = mine[key] ?? {};
      const baseEntries = base[key] ?? {};
      for (const [entry, value] of Object.entries(mineEntries)) {
        // A previous callback result is not a local edit. A second CLI
        // command can make even an unchanged provisional value explicit.
        if (key === 'values' && base.seedState?.pending && !mine.seedState?.pending &&
            same(value, mine.seedState?.generated?.[entry])) continue;
        if (!same(value, baseEntries[entry])) merged[entry] = value;
      }
      for (const entry of Object.keys(baseEntries)) {
        if (!(entry in mineEntries)) delete merged[entry];
      }
      return merged;
    };
    const { retired: _theirs, ...rest } = theirs;
    const retired = entries('retired');
    const owned = {};
    for (const key of ['defaults', 'declared']) if (key in mine) owned[key] = mine[key];
    if (selecting || (!theirs.seedState?.pending && !same(mine.seedState, base.seedState))) owned.seedState = mine.seedState;
    return { ...rest, ...owned, values: selecting ? mine.values : entries('values'), ...(Object.keys(retired).length ? { retired } : {}) };
  };
  // The first Subject publishes even when its file is unchanged. Keep the
  // hint in the dev transport so deployed pages never receive it.
  let guided = false;
  const bridge = {
    selectedWork: selected ?? undefined,
    subjects: () => texts.keys(),
    read(subject) {
      const text = texts.get(subject);
      return text === undefined ? null : JSON.parse(text);
    },
    write(subject, file, nextGesture) {
      if (!guided && typeof window !== 'undefined' && window.top === window && window.location?.pathname === ${scriptJson(base)}) {
        guided = true;
        console.info('[mallestudio] Standalone page. Open the Workbench for the sidebar and Stage: ' + window.location.origin + ${scriptJson(base + WORKBENCH_PATH)});
      }
      const text = JSON.stringify(file);
      if (texts.get(subject) === text) return;
      // Never coalesce the end of one drag with the start of another.
      if (gesture !== nextGesture) flush();
      gesture = nextGesture;
      inspect(subject, text);
      texts.set(subject, text);
      retried.delete(subject);
      schedule(subject, text);
      // Store writes all Subjects of a choice synchronously. Flush together
      // at the end of that turn, ahead of unrelated drags still coalescing.
      if (seedSubjects.has(subject) && seeds(texts) !== seeds(expected)) queueMicrotask(flush);
    },
    subscribeBatch(listener) {
      batchListeners.add(listener);
      return () => batchListeners.delete(listener);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  // A change made elsewhere (an agent's \`mallestudio set\`, another page): it wins over this page's writes in
  // flight, which the server refuses, but this page's changes not yet on disk are kept and written again.
  const adopt = (subject, text, writtenAt, commandId, selecting) => {
    // Reconnect or a refusal can report the last confirmed file, including
    // absence. A lost write never established the expected base.
    if ((disk.get(subject) ?? null) === text) {
      if ((expected.get(subject) ?? null) !== text) {
        if (text === null) expected.delete(subject);
        else expected.set(subject, text);
        const mine = texts.get(subject);
        // One automatic retry per edit or reconnect. A persistent disk
        // failure must not start a write loop.
        if (mine !== undefined && mine !== text && !retried.has(subject)) {
          retried.add(subject);
          schedule(subject, mine);
        }
      }
      return;
    }
    let file = null;
    if (text === null) {
      disk.delete(subject);
      expected.delete(subject);
      lastSent.delete(subject);
      retried.delete(subject);
      texts.delete(subject);
      pending.delete(subject);
    } else {
      file = merge(subject, JSON.parse(text), selecting);
      const merged = JSON.stringify(file);
      disk.set(subject, text);
      expected.set(subject, text);
      texts.set(subject, merged);
      if (merged === text) pending.delete(subject);
      else schedule(subject, merged);
    }
    return { subject, file, writtenAt, commandId, ...(selecting ? { retainedSelection: true } : {}) };
  };
  const announceChanges = changes => {
    if (!changes.length) return;
    for (const listener of [...batchListeners]) {
      try { listener(changes); } catch (error) { console.error('[mallestudio] A subscriber threw:', error); }
    }
    for (const { subject, file, writtenAt, commandId } of changes) {
      for (const listener of [...listeners]) {
        try { listener(subject, file, writtenAt, commandId); } catch (error) { console.error('[mallestudio] A subscriber threw:', error); }
      }
    }
  };
  const confirm = ({ subject, text }) => {
    if (text === null) return;
    if (lastSent.get(subject) === text) {
      lastSent.delete(subject);
      retried.delete(subject);
      // A command can briefly match the drag, revert it, and leave the
      // original base valid. The accepted write then wins on disk too.
      if (!pending.has(subject) && texts.get(subject) === disk.get(subject) && texts.get(subject) !== text) {
        return adopt(subject, text, null);
      }
      expected.set(subject, text);
      if (pending.get(subject) === text) pending.delete(subject);
    }
    disk.set(subject, text);
  };
  let revision = 0;
  // One receiver for live changes, refused writes and reconnects. A sync
  // can be the first time this page learns of an entire selection.
  const receive = ({ files, changes, from, commandId }) => {
    if (from === page) return announceChanges(changes.map(confirm).filter(Boolean));
    if (files) {
      changes = [];
      for (const subject of new Set([...disk.keys(), ...expected.keys(), ...Object.keys(files)])) {
        const file = Object.hasOwn(files, subject) ? files[subject] : null;
        // A half-saved file is still there. Wait for the next save.
        if (file && typeof file.text !== 'string') continue;
        changes.push({ subject, text: file?.text ?? null, writtenAt: file?.writtenAt ?? null });
      }
    }
    for (const { subject, text } of changes) inspect(subject, text);
    if (!seedSubjects.size) {
      for (const { subject, text, writtenAt } of changes) {
        const change = adopt(subject, text, writtenAt ?? null, commandId);
        if (change) announceChanges([change]);
      }
      return;
    }
    const next = new Map(disk);
    for (const { subject, text } of changes) {
      if (text === null) next.delete(subject);
      else next.set(subject, text);
    }
    const before = seeds(disk);
    const after = seeds(next);
    const local = seeds(texts);
    if (before !== after && (before !== '[]' || (local !== '[]' && local !== after))) {
      // A command can omit every unchanged sibling. Complete its snapshot
      // from confirmed files only. Never lay a departing draft over it.
      const id = commandId ?? page + '-' + ++revision;
      const times = new Map(changes.map(({ subject, writtenAt }) => [subject, writtenAt]));
      const subjects = new Set([...next.keys(), ...texts.keys(), ...disk.keys()]);
      pending.clear();
      lastSent.clear();
      retried.clear();
      for (const entries of [disk, expected, texts]) {
        entries.clear();
        for (const [key, text] of next) entries.set(key, text);
      }
      announceChanges(Array.from(subjects, subject => ({
        subject, file: bridge.read(subject), writtenAt: times.get(subject) ?? null, commandId: id,
      })));
      return;
    }
    // An edit to the departing Seed can arrive while our own choice is
    // in flight. Merge its metadata, but keep the entire target's values.
    const selecting = before !== '[]' && before !== local;
    announceChanges(changes.map(({ subject, text, writtenAt }) =>
      adopt(subject, text, writtenAt ?? null, commandId, selecting)).filter(Boolean));
  };
  const sync = () => {
    retried.clear();
    channel.send(${JSON.stringify(SUBJECT_SYNC_EVENT)}, { ...identity, from: page });
  };
  let retrySync;
  channel.on(${JSON.stringify(SUBJECT_CHANGED_EVENT)}, (change) => {
    if (!change || change.work !== work || (selected != null ? change.implicitOnly : change.namedOnly)) return;
    if (change.resync && selected != null && (!change.to || change.to === page)) {
      if (!retrySync) retrySync = setTimeout(() => {
        retrySync = undefined;
        sync();
      }, 500);
      return;
    }
    if (change.files || change.changes) receive(change);
    else if (typeof change.subject === 'string') receive({ ...change, changes: [change] });
  });
  channel.on(${JSON.stringify(SUBJECT_SNAPSHOT_EVENT)}, snapshot => {
    if (snapshot?.work === work && snapshot.to === page && snapshot.files) receive(snapshot);
  });
  channel.ready(sync);
  // Leaving the page sends what is still waiting.
  window.addEventListener('pagehide', flush);
  globalThis[FILES] ??= bridge;
})();
`;
}

const writerCode = `  const KEY = Symbol.for(${JSON.stringify(SOURCE_WRITER_KEY)});
  const announce = () => window.dispatchEvent(new Event(${JSON.stringify(SOURCE_WRITER_EVENT)}));
  const waiting = new Map();
  let seq = 0;
  const prefix = Math.random().toString(36).slice(2, 8);
  const settle = (id, fn, value) => {
    const entry = waiting.get(id);
    if (!entry) return;
    waiting.delete(id);
    clearTimeout(entry.timer);
    entry[fn](value);
  };
  const work = globalThis[Symbol.for(${JSON.stringify(SUBJECT_FILES_KEY)})]?.selectedWork;
  const writer = {
    apply(request) {
      return new Promise((resolve, reject) => {
        const id = prefix + '-' + ++seq;
        const timer = setTimeout(() => settle(id, 'reject', new Error('the dev server did not answer')), ${TIMEOUT_MS});
        waiting.set(id, { resolve, reject, timer });
        hot.send(${JSON.stringify(APPLY_EVENT)}, { id, request, work });
      });
    },
  };
  hot.on(${JSON.stringify(RESULT_EVENT)}, (reply) => {
    if (!reply || typeof reply.id !== 'string') return;
    if (typeof reply.error === 'string') settle(reply.id, 'reject', new Error(reply.error));
    else settle(reply.id, 'resolve', { results: reply.results, site: reply.site });
  });
  const connect = () => {
    if (globalThis[KEY] === writer) return;
    globalThis[KEY] = writer;
    announce();
  };
  hot.on('vite:ws:disconnect', () => {
    for (const id of [...waiting.keys()]) settle(id, 'reject', new Error('the dev server disconnected'));
    if (globalThis[KEY] !== writer) return;
    delete globalThis[KEY];
    announce();
  });
  hot.on('vite:ws:connect', connect);
  connect();
`;
