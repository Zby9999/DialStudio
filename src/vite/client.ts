import {
  DEFAULT_WORK,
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
 * - The Subject file bridge (always): the work's Subject files as they were on disk
 *   when this module was served, written into the module so they are there before any
 *   panel registers; writes coalesced per Subject; changes on disk pushed back.
 * - The source writer for Save changes (unless `save` is off).
 */
export function clientCode({ save, subjects }: { save: boolean; subjects: Record<string, string> }): string {
  return `const hot = import.meta.hot;
if (hot && typeof window !== 'undefined') {
  // Vite's client holds back what is sent before its socket opens and sends it once open, so the files are asked
  // for once, as soon as the socket is there. Vite reloads the page when the server comes back after a restart.
  const channel = { send: (event, data) => hot.send(event, data), on: (event, listener) => hot.on(event, listener), ready: (listener) => listener() };
${subjectBridgeCode(subjects)}
${save ? writerCode : ''}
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
export function subjectBridgeCode(subjects: Record<string, string>): string {
  return `  const FILES = Symbol.for(${JSON.stringify(SUBJECT_FILES_KEY)});
  // This page, so the changes it made itself are not taken back from the server, even an older one mid-drag.
  const page = Math.random().toString(36).slice(2);
  const embedded = Object.entries(${scriptJson(subjects)});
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
  let timer = null;
  const flush = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    for (const [subject, text] of pending) {
      const base = expected.has(subject) ? expected.get(subject) : null;
      channel.send(${JSON.stringify(SUBJECT_WRITE_EVENT)}, { work: ${JSON.stringify(DEFAULT_WORK)}, from: page, subject, text, base });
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
  const merge = (subject, theirs) => {
    const mineText = texts.get(subject);
    if (mineText === undefined || mineText === disk.get(subject)) return theirs;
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
    return { ...rest, ...owned, values: entries('values'), ...(Object.keys(retired).length ? { retired } : {}) };
  };
  const bridge = {
    read(subject) {
      const text = texts.get(subject);
      return text === undefined ? null : JSON.parse(text);
    },
    write(subject, file) {
      const text = JSON.stringify(file);
      if (texts.get(subject) === text) return;
      texts.set(subject, text);
      retried.delete(subject);
      schedule(subject, text);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  // A change made elsewhere (an agent's \`dialstudio set\`, another page): it wins over this page's writes in
  // flight, which the server refuses, but this page's changes not yet on disk are kept and written again.
  const adopt = (subject, text, writtenAt, commandId) => {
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
      file = merge(subject, JSON.parse(text));
      const merged = JSON.stringify(file);
      disk.set(subject, text);
      expected.set(subject, text);
      texts.set(subject, merged);
      if (merged === text) pending.delete(subject);
      else schedule(subject, merged);
    }
    for (const listener of [...listeners]) {
      try { listener(subject, file, writtenAt, commandId); } catch (error) { console.error('[dialstudio] A subscriber threw:', error); }
    }
  };
  channel.on(${JSON.stringify(SUBJECT_CHANGED_EVENT)}, (change) => {
    if (!change || change.work !== ${JSON.stringify(DEFAULT_WORK)} || typeof change.subject !== 'string') return;
    const subject = change.subject;
    const text = typeof change.text === 'string' ? change.text : null;
    if (change.from === page) {
      if (text === null) return;
      if (lastSent.get(subject) === text) {
        lastSent.delete(subject);
        retried.delete(subject);
        // A command can briefly match the drag, revert it, and leave the
        // original base valid. The accepted write then wins on disk too.
        if (!pending.has(subject) && texts.get(subject) === disk.get(subject) && texts.get(subject) !== text) {
          adopt(subject, text, null);
          return;
        }
        expected.set(subject, text);
        if (pending.get(subject) === text) pending.delete(subject);
      }
      disk.set(subject, text);
      return;
    }
    adopt(subject, text, typeof change.writtenAt === 'number' ? change.writtenAt : null, change.commandId);
  });
  // The files as they are now, asked for each time the channel connects (issue #54): a change made after this page
  // read them and before it connected went out to the pages connected then, not to this one. Each file that differs
  // from what this page knows is taken like a change made elsewhere, so its own changes not yet on disk stay.
  channel.on(${JSON.stringify(SUBJECT_SNAPSHOT_EVENT)}, (snapshot) => {
    if (!snapshot || snapshot.work !== ${JSON.stringify(DEFAULT_WORK)} || snapshot.to !== page) return;
    const files = snapshot.files;
    if (!files || typeof files !== 'object') return;
    const entry = (subject) => (Object.hasOwn(files, subject) ? files[subject] : null);
    for (const subject of new Set([...disk.keys(), ...expected.keys(), ...Object.keys(files)])) {
      const file = entry(subject);
      // There but not a Subject file (half-saved by an editor): keep what this page has until the next save.
      if (file && typeof file.text !== 'string') continue;
      adopt(subject, file ? file.text : null, file && typeof file.writtenAt === 'number' ? file.writtenAt : null);
    }
  });
  channel.ready(() => {
    retried.clear();
    channel.send(${JSON.stringify(SUBJECT_SYNC_EVENT)}, { work: ${JSON.stringify(DEFAULT_WORK)}, from: page });
  });
  // Leaving the page sends what is still waiting.
  window.addEventListener('pagehide', flush);
  globalThis[FILES] ??= bridge;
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
  const writer = {
    apply(request) {
      return new Promise((resolve, reject) => {
        const id = prefix + '-' + ++seq;
        const timer = setTimeout(() => settle(id, 'reject', new Error('the dev server did not answer')), ${TIMEOUT_MS});
        waiting.set(id, { resolve, reject, timer });
        hot.send(${JSON.stringify(APPLY_EVENT)}, { id, request });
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
