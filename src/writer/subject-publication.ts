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

/** Serialize the final read and rename across the dev server and CLI. Each
 * contender announces itself before checking for others. A writer already
 * inside keeps its marker until every rename finishes. Contenders always
 * remove only their own marker and yield before retrying. No await inside
 * the critical section, so the page can keep staging a drag while it waits. */
export async function publishSubjects<T>(dir: string, publish: () => T): Promise<T> {
  const deadline = Date.now() + 2000;
  for (;;) {
    const marker = fs.mkdtempSync(path.join(dir, prefix + process.pid + '-'));
    const own = path.basename(marker);
    try {
      if (!publicationPending(dir, own)) return publish();
    } finally {
      fs.rmdirSync(marker);
    }
    if (Date.now() >= deadline) throw new Error('another writer is busy with this work. Try again.');
    await delay(2 + Math.random() * 5);
  }
}
