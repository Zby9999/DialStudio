import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const prefix = '.dialstudio-publish-';

// An interrupted writer can leave its empty directory behind. Signal zero
// checks whether its process still exists without delivering a signal.
export function processExists(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0 || pid > 0x7fffffff) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

export function publicationPending(dir: string, own?: string): boolean {
  try {
    return fs.readdirSync(dir).some(name =>
      name !== own && name.startsWith(prefix) && processExists(Number(name.slice(prefix.length).split('-', 1)[0])));
  } catch (error) {
    if (own) throw error;
    return false; // A watcher can outlive the directory.
  }
}

const busy = Symbol('busy');

async function tryPublish<T>(dir: string, publish: () => T | Promise<T>): Promise<T | typeof busy> {
  const marker = fs.mkdtempSync(path.join(dir, prefix + process.pid + '-'));
  try {
    if (publicationPending(dir, path.basename(marker))) return busy;
    const result = publish();
    // Keep the marker while the development server resolves imports.
    return result instanceof Promise ? await result : result;
  } finally {
    fs.rmdirSync(marker);
  }
}

/** Serialize the final read and rename across the dev server and CLI. Each
 * contender announces itself before checking for others. A writer already
 * inside keeps its marker until every rename finishes. Contenders always
 * remove only their own marker and yield before retrying. A source writer
 * can await Vite while holding the project marker. Work writes stay synchronous. */
export async function publishSubjects<T>(dir: string, publish: () => T | Promise<T>, sourceRoot?: string): Promise<T> {
  const deadline = Date.now() + 2000;
  // A source edit takes the project first, then the Work. Both markers
  // are released before retrying, even if only the Work was busy.
  const attempt = () => tryPublish(dir, publish);
  for (;;) {
    const result = await (sourceRoot ? tryPublish(sourceRoot, attempt) : attempt());
    if (result !== busy) return result;
    if (Date.now() >= deadline) throw new Error('another writer is busy with this work. Try again.');
    await delay(2 + Math.random() * 5);
  }
}
