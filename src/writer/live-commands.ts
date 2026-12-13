// A delayed file watcher sees only the last rename. While a dev server
// has pages, give it each completed command in publication order, including
// intermediate values that could otherwise never reach the undo stack.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FileEdit } from '../cli/subjects';
import { FILE_KEY, VALUE_HISTORY_LIMIT } from './protocol';
import { processExists } from './subject-publication';

// Each server has a private inbox per Work. Key it by project identity and
// Work id so a missing or replaced Work directory keeps the same address.
function inboxRoot(work: string, create: boolean) {
  const project = fs.statSync(path.resolve(work, '../../..'), { bigint: true });
  const uid = process.getuid?.();
  // Without POSIX ownership checks only use a temp folder inside this
  // user's profile. A shared system temp directory is unsuitable.
  if (uid === undefined) {
    const relative = path.relative(fs.realpathSync(os.homedir()), fs.realpathSync(os.tmpdir()));
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return;
  }
  const base = path.join(os.tmpdir(), `dialstudio-live-${uid ?? 'user'}-${project.dev}-${project.ino}-${path.basename(work)}`);
  if (create) fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(base, { throwIfNoEntry: false });
  if (!stat?.isDirectory() || (uid !== undefined && (stat.uid !== uid || (stat.mode & 0o077)))) return;
  return base;
}

const reader = /^(\d+)-[a-zA-Z0-9]{6}$/;
const notice = /^\d{20}-\d+$/;
const renewEvery = 30_000;

// A stalled server still needs the predecessor of each Subject touched
// by the retained changes. One older command may cover several Subjects.
function trimPending(dir: string) {
  const pending = fs.readdirSync(dir).filter(name => notice.test(name));
  if (pending.length <= VALUE_HISTORY_LIMIT + 1) return;
  const covered = new Set<string>();
  for (const old of pending.sort().slice(0, -VALUE_HISTORY_LIMIT).reverse()) {
    const file = path.join(dir, old);
    const { changes } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const before = covered.size;
    for (const [subject] of changes) covered.add(subject);
    if (before === covered.size) fs.unlinkSync(file);
  }
}

// A server killed during an edit cannot run its disconnect handler. Never
// replay its notifications into a later session, even in the same project.
function activeInboxes(base: string) {
  const active: string[] = [];
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    const match = reader.exec(entry.name);
    if (!entry.isDirectory() || !match) continue;
    const dir = path.join(base, entry.name);
    const live = processExists(Number(match[1]));
    const lease = fs.lstatSync(path.join(dir, 'live'), { throwIfNoEntry: false });
    if (live && lease?.isFile() && Date.now() - lease.mtimeMs < 4 * renewEvery) {
      active.push(dir);
      continue;
    }
    // A reused PID cannot keep an abandoned inbox alive. A suspended
    // server can renew its lease and resume listening when it wakes up.
    try {
      for (const name of fs.readdirSync(dir)) {
        if (notice.test(name.replace(/\.tmp$/, '')) || (!live && name === 'live')) fs.unlinkSync(path.join(dir, name));
      }
      if (!live) fs.rmdirSync(dir);
    } catch { /* A concurrent cleanup may have taken it first. */ }
  }
  return active;
}

/** Called under the publication guard, only after the last rename succeeded.
 * No server means no inbox and no writes outside the project. */
export function notifyCommand(work: string, writes: FileEdit[], writtenAt: number, revision?: string) {
  try {
    const base = inboxRoot(work, false);
    if (!base) return;
    const id = process.hrtime.bigint().toString().padStart(20, '0') + '-' + process.pid;
    const changes = writes.map(edit => [path.basename(edit.file, '.json'), edit.text]);
    const message = JSON.stringify({ writtenAt, changes, revision });
    for (const dir of activeInboxes(base)) {
      const file = path.join(dir, id);
      try {
        fs.writeFileSync(file + '.tmp', message, { mode: 0o600, flag: 'wx' });
        fs.renameSync(file + '.tmp', file);
        trimPending(dir);
      } catch { /* The last page may have disconnected during publication. */ }
    }
  } catch { /* A missing temporary directory cannot invalidate a completed edit. */ }
}

// Studios may have many Work inboxes in one host. They share a single
// process hook, and the last disconnect releases that hook too.
const openInboxes = new Set<() => void>();
function closeInboxes() {
  for (const close of openInboxes) close();
}

export function listenForCommands(work: string, hear: (edits: [string, string][], writtenAt: number, commandId: string) => void) {
  try {
    const base = inboxRoot(work, true);
    if (!base) return;
    activeInboxes(base);
    const dir = fs.mkdtempSync(path.join(base, process.pid + '-'));
    const lease = path.join(dir, 'live');
    fs.writeFileSync(lease, '', { flag: 'wx', mode: 0o600 });
    const renewal = setInterval(() => {
      const now = new Date();
      try { fs.utimesSync(lease, now, now); } catch { clearInterval(renewal); }
    }, renewEvery);
    renewal.unref();
    function drain() {
      // Delivery can overlap more commands. Finish them before a watcher
      // reads the final file, or the page would visit that file twice.
      let last = '';
      for (;;) {
        let names: string[];
        try { names = fs.readdirSync(dir).filter(name => name > last && notice.test(name)); } catch { return; }
        if (!names.length) return;
        for (const name of names.sort()) {
          last = name;
          const file = path.join(dir, name);
          let message;
          try {
            const text = fs.readFileSync(file, 'utf8');
            fs.unlinkSync(file);
            message = JSON.parse(text);
          } catch { continue; } // The regular watcher still follows the files.
          if (!Number.isFinite(message?.writtenAt) || !Array.isArray(message.changes)) continue;
          const edits: [string, string][] = [];
          for (const edit of message.changes) {
            if (Array.isArray(edit) && typeof edit[0] === 'string' && FILE_KEY.test(edit[0]) && typeof edit[1] === 'string') {
              edits.push([edit[0], edit[1]]);
            }
          }
          hear(edits, message.writtenAt, typeof message.revision === 'string' ? message.revision : name);
        }
      }
    }
    let watcher: fs.FSWatcher | undefined;
    try {
      watcher = fs.watch(dir, { persistent: false }, (_event, name) => {
        if (!name || notice.test(name.toString())) drain();
      });
      watcher.on('error', () => watcher?.close());
    } catch { /* The work directory watcher drains notices as well. */ }
    // The OS can start watching after a command has already arrived. Do one
    // catch-up pass for this registration, even if no later event wakes it.
    const catchUp = setTimeout(drain, 100);
    catchUp.unref();
    const close = () => {
      clearTimeout(catchUp);
      clearInterval(renewal);
      watcher?.close();
      if (!openInboxes.delete(close)) return;
      if (!openInboxes.size) process.off('exit', closeInboxes);
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Already removed. */ }
      try { fs.rmdirSync(base); } catch { /* Other hosts still have pages. */ }
    };
    if (!openInboxes.size) process.once('exit', closeInboxes);
    openInboxes.add(close);
    return { drain, close };
  } catch { return; }
}
