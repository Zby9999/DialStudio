// A delayed file watcher sees only the last rename. While a dev server
// has pages, give it each completed command in publication order, including
// intermediate values that could otherwise never reach the undo stack.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FILE_KEY, VALUE_HISTORY_LIMIT } from './protocol';
import { processExists } from './subject-publication';

// Each server has its own private, disposable inbox. Project identity
// survives symlinked paths and a missing or replaced work directory.
function inboxRoot(work: string, create: boolean) {
  const project = fs.statSync(path.resolve(work, '../../..'), { bigint: true });
  const uid = process.getuid?.();
  const base = path.join(os.tmpdir(), `dialstudio-live-${uid ?? 'user'}-${project.dev}-${project.ino}`);
  if (create) fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(base, { throwIfNoEntry: false });
  if (!stat?.isDirectory() || (uid !== undefined && (stat.uid !== uid || (stat.mode & 0o077)))) return;
  return base;
}

const reader = /^(\d+)-[a-zA-Z0-9]{6}$/;
const notice = /^\d{20}-\d+$/;

// A server killed during an edit cannot run its disconnect handler. Never
// replay its notifications into a later session, even in the same project.
function activeInboxes(base: string) {
  const active: string[] = [];
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    const match = reader.exec(entry.name);
    if (!entry.isDirectory() || !match) continue;
    const dir = path.join(base, entry.name);
    if (processExists(Number(match[1]))) active.push(dir);
    else {
      try {
        for (const name of fs.readdirSync(dir)) {
          if (notice.test(name.replace(/\.tmp$/, ''))) fs.unlinkSync(path.join(dir, name));
        }
        fs.rmdirSync(dir);
      } catch { /* A concurrent cleanup may have taken it first. */ }
    }
  }
  return active;
}

/** Called under the publication guard, only after the last rename succeeded.
 * No server means no inbox and no writes outside the project. */
export function notifyCommand(work: string, writes: { file: string; text: string }[], writtenAt: number) {
  try {
    const base = inboxRoot(work, false);
    if (!base) return;
    const id = process.hrtime.bigint().toString().padStart(20, '0') + '-' + process.pid;
    const changes = writes.map(edit => [path.basename(edit.file, '.json'), edit.text]);
    const message = JSON.stringify({ writtenAt, changes });
    for (const dir of activeInboxes(base)) {
      const file = path.join(dir, id);
      try {
        fs.writeFileSync(file + '.tmp', message, { mode: 0o600, flag: 'wx' });
        fs.renameSync(file + '.tmp', file);
        // Keep the last undoable steps and the state just before them, even
        // if a server is paused in a debugger for the whole session.
        const pending = fs.readdirSync(dir).filter(name => notice.test(name));
        if (pending.length > VALUE_HISTORY_LIMIT + 1) {
          for (const old of pending.sort().slice(0, -VALUE_HISTORY_LIMIT - 1)) fs.rmSync(path.join(dir, old), { force: true });
        }
      } catch { /* The last page may have disconnected during publication. */ }
    }
  } catch { /* A missing temporary directory cannot invalidate a completed edit. */ }
}

export function listenForCommands(work: string, hear: (subject: string, text: string, writtenAt: number) => void) {
  try {
    const base = inboxRoot(work, true);
    if (!base) return;
    activeInboxes(base);
    const dir = fs.mkdtempSync(path.join(base, process.pid + '-'));
    function drain() {
      let names: string[];
      try { names = fs.readdirSync(dir); } catch { return; }
      for (const name of names.filter(name => notice.test(name)).sort()) {
        const file = path.join(dir, name);
        try {
          const { writtenAt, changes } = JSON.parse(fs.readFileSync(file, 'utf8'));
          fs.unlinkSync(file);
          if (!Number.isFinite(writtenAt) || !Array.isArray(changes)) continue;
          for (const [subject, text] of changes) {
            if (typeof subject === 'string' && FILE_KEY.test(subject) && typeof text === 'string') hear(subject, text, writtenAt);
          }
        } catch { /* Disk changes are still picked up by the regular watcher. */ }
      }
    }
    let watcher: fs.FSWatcher | undefined;
    try {
      watcher = fs.watch(dir, { persistent: false }, (_event, name) => {
        if (!name || notice.test(name.toString())) drain();
      });
      watcher.on('error', () => watcher?.close());
    } catch { /* The work directory watcher drains notices as well. */ }
    const close = () => {
      watcher?.close();
      process.off('exit', close);
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Already removed. */ }
      try { fs.rmdirSync(base); } catch { /* Other hosts still have pages. */ }
    };
    process.once('exit', close);
    return { drain, close };
  } catch { return; }
}
