// The disk half of keeping current values (docs/adr/0002): each Subject of a work has one JSON file,
// `dialstudio/works/<work>/<subject>.json` at the project root, meant to be committed. The page sends a
// Subject's whole file whenever its values change (coalesced in the page); this module writes it, and
// reports files changed by anyone else (an agent, a person, a git checkout) so the page can follow them.
//
// No file here is in the module graph, so writing one never triggers a hot update.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { writeFiles } from '../cli/subjects';
import { workDirectory } from '../studio/manifest';
import { DEFAULT_WORK, FILE_KEY, MAX_SUBJECT_FILE } from '../writer/protocol';
import { publicationPending, publishSubjects } from '../writer/subject-publication';
import { listenForCommands, notifyCommand } from '../writer/live-commands';

export type SubjectTexts = Record<string, string>;
/** Every Subject file by Subject: its compact text, or null when the file is there but not a Subject file (half-saved by an editor), and its mtime. */
export type SubjectSnapshot = Record<string, { text: string | null; writtenAt: number | null }>;
export type SubjectChange = { subject: string; text: string | null; writtenAt: number | null; commandId?: string };

type Edit = { subject: string; text: string; base: string | null };
type SeedWrite = { gesture?: string; work: string; from: string; seeds: string; edits: Edit[] };
export type SeedPublication = { changes: SubjectChange[]; commandId: string } | { files: SubjectSnapshot };

export interface SubjectFiles {
  readonly work: string;
  /** `dialstudio/works/<work>`. */
  readonly dir: string;
  /** The Work directory may have been replaced since this host started. */
  safe(): boolean;
  /**
   * Every Subject file of the work as compact JSON text, keyed by Subject. Unreadable files are left out.
   * Reading an edit for one page never counts as telling all the other pages about it.
   */
  read(): SubjectTexts;
  /** Take every Subject file as it is now as already known, so `changed` reports only what changes after. */
  baseline(): void;
  /**
   * Keep a Subject's file. Resolves with its compact text, or null when this write needs no immediate broadcast.
   * `base` is what the page believes the file holds (compact text, null for no file). When the file holds
   * something else, someone wrote it in between (`mallestudio set` mid-drag). If the file already matches the
   * request, confirm it so the sender can advance its base. Otherwise return the file with `external` for merging.
   */
  write(subject: string, text: string, base?: string | null, beforePublish?: () => void): Promise<{ text: string | null; external: boolean; writtenAt?: number | null } | null>;
  /**
   * Every Subject file of the work as it is now, with its mtime, for a page catching up (SUBJECT_SYNC_EVENT). Read
   * once the writes queued before the call have landed, so it is never older than what they told their pages.
   * Like `read`, leaves the watcher to report any change to the other pages.
   */
  snapshot(): Promise<SubjectSnapshot>;
  /** Compare the entire Seed choice under the publication guard, including
   * when only a sibling without a Seed has a new value. */
  writeSeeded(write: SeedWrite, beforePublish?: () => void): Promise<SeedPublication>;
  /** Whether a watcher event's path is one of the work's Subject files. */
  owns(file: string): boolean;
  /**
   * A file event under `dir`. Returns the Subject and its compact text (null when deleted) when the change did not
   * come from `write`, so the page should hear about it; null otherwise. `writtenAt` is when the file was written
   * (its mtime, null when deleted): files one set or batch wrote share a timestamp, so the page's undo
   * history makes them one step whenever the watcher reports them.
   */
  changed(file: string): SubjectChange | null;
  /** Keep command notifications only while this host has pages. */
  listen(hear: (changes: SubjectChange[], commandId: string) => void): () => void;
}

/** Compact JSON of a Subject file's contents, or null when they are not one. */
export function compactSubjectText(text: string): string | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || !isRecord(parsed.values)) return null;
    return JSON.stringify(parsed);
  } catch {
    return null;
  }
}

export function seedOf(text: string | null): [string, unknown] | undefined {
  if (!text?.includes('"seed"')) return;
  const { declared, values } = JSON.parse(text);
  for (const [key, control] of Object.entries(declared?.controls ?? {})) {
    if (isRecord(control) && control.type === 'seed') return [key, values[key]];
  }
}

/** On macOS a directory event can cover two completed CLI commands. By then
 * only the last value is on disk. Watch the files themselves while a page is
 * connected. Directory events still discover new files and cover watch errors. */
export function watchReplacements(files: SubjectFiles, notify: (change: SubjectChange | null) => void, batch?: (changes: SubjectChange[], commandId: string) => void) {
  const active = new Map<string, fs.FSWatcher>();
  const deferred = new Set<string>();
  let clients = 0;
  let stop: (() => void) | undefined;
  function follow(file: string) {
    if (!clients || process.platform !== 'darwin' || active.has(file)) return;
    try {
      const watcher = fs.watch(file, { persistent: false }, () => {
        if (active.get(file) !== watcher) return;
        // Atomic rename replaces the inode. Attach to the replacement first.
        release();
        report(file);
      });
      function release() {
        if (active.get(file) === watcher) active.delete(file);
        watcher.close();
      }
      active.set(file, watcher);
      watcher.on('error', release);
    } catch {
      // A deletion or a file descriptor limit leaves the directory watcher in charge.
    }
  }
  function report(file: string) {
    if (!files.owns(file)) return;
    follow(file);
    // A watcher can run between two renames, even when the second rename
    // will fail and the first will be rolled back. Read the committed state.
    if (deferred.has(file)) return;
    if (clients && publicationPending(files.dir)) {
      deferred.add(file);
      setTimeout(() => {
        deferred.delete(file);
        report(file);
      }, 5).unref();
      return;
    }
    notify(files.changed(file));
  }
  function connect() {
    if (++clients === 1) stop = files.listen(batch ?? (changes => changes.forEach(notify)));
    if (clients === 1 && process.platform === 'darwin' && files.safe()) {
      let names: string[] = [];
      try { names = fs.readdirSync(files.dir); } catch { /* the first file may not exist yet */ }
      for (const name of names) {
        const file = path.join(files.dir, name);
        if (files.owns(file)) follow(file);
      }
    }
    return () => {
      if (--clients) return;
      stop?.();
      for (const watcher of active.values()) watcher.close();
      active.clear();
    };
  }
  return { report, connect };
}

function fileTime(file: string): number | null {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

export function createSubjectFiles(root: string, work = DEFAULT_WORK): SubjectFiles {
  const dir = workDirectory(root, work);
  const safe = () => {
    try { return workDirectory(root, work) === dir; } catch { return false; }
  };
  const regularOrMissing = (file: string) => {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    return !stat || stat.isFile();
  };
  // A watcher event can be skipped only if every page already knows this text (null for a missing file).
  const known = new Map<string, string | null>();
  let commands: ReturnType<typeof listenForCommands>;
  // A page can load or sync between two edits before the watcher sees either (#122). If it saw a different
  // file, even a change back to the last broadcast must reach it. Never mark the page's own read as broadcast.
  const forgetDifferences = (seen: (subject: string) => string | null | undefined) => {
    for (const [subject, text] of known) if (seen(subject) !== text) known.delete(subject);
  };
  // Writes queued or under way, per Subject: what the disk holds meanwhile is this process's own, half way.
  const writing = new Map<string, number>();
  let queue = Promise.resolve();
  /** Run `task` after everything queued before it; a failure does not stop the queue. */
  const enqueue = <T>(task: () => T | Promise<T>): Promise<T> => {
    const run = queue.then(task);
    queue = run.then(() => {}, () => {});
    return run;
  };

  const fileOf = (subject: string) => path.join(dir, `${subject}.json`);
  const readCompact = (file: string): string | null => {
    try {
      if (!regularOrMissing(file)) return null;
      return compactSubjectText(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  };

  /** Every Subject file's compact text (null: there but not a Subject file), by Subject in name order. */
  const readAll = (): [string, string | null][] => {
    let names: string[] = [];
    try {
      names = fs.readdirSync(workDirectory(root, work));
    } catch {
      return [];
    }
    return names
      .sort()
      .map((name) => (name.endsWith('.json') ? name.slice(0, -5) : ''))
      .filter((subject) => FILE_KEY.test(subject))
      .map((subject) => [subject, readCompact(fileOf(subject))]);
  };

  const take = () => {
    commands?.drain();
    const files: SubjectSnapshot = {};
    let names: string[] = [];
    try {
      names = fs.readdirSync(workDirectory(root, work));
    } catch (error) {
      // No folder: no Subject has a file yet. Anything else is not an answer the page could trust.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    for (const name of names.sort()) {
      const subject = name.endsWith('.json') ? name.slice(0, -5) : '';
      if (!FILE_KEY.test(subject)) continue;
      const file = path.join(dir, name);
      if (!regularOrMissing(file)) continue;
      const writtenAt = fileTime(file);
      if (writtenAt === null) continue;
      // Half-saved by an editor is still there: the page keeps what it has, as the watcher does.
      files[subject] = { text: readCompact(file), writtenAt };
    }
    // Missing means the page drops the file (null). An incomplete file leaves its old contents unknown.
    forgetDifferences((subject) => (Object.hasOwn(files, subject) ? files[subject].text ?? undefined : null));
    return files;
  };

  return {
    work, dir, safe,
    listen(hear) {
      commands = listenForCommands(dir, (edits, writtenAt, commandId) => {
        const changes: SubjectChange[] = [];
        for (const [subject, raw] of edits) {
          const text = compactSubjectText(raw);
          if (text === null || known.get(subject) === text) continue;
          known.set(subject, text);
          changes.push({ subject, text, writtenAt, commandId });
        }
        if (changes.length) hear(changes, commandId);
      });
      return () => {
        commands?.close();
        commands = undefined;
      };
    },
    read() {
      commands?.drain();
      const texts: SubjectTexts = {};
      for (const [subject, text] of readAll()) if (text !== null) texts[subject] = text;
      forgetDifferences((subject) => (Object.hasOwn(texts, subject) ? texts[subject] : null));
      return texts;
    },
    baseline() {
      for (const [subject, text] of readAll()) known.set(subject, text);
    },
    write(subject, text, base, beforePublish) {
      if (!FILE_KEY.test(subject)) return Promise.reject(new Error(`"${subject}" can't name a Subject file`));
      if (text.length > MAX_SUBJECT_FILE) return Promise.reject(new Error(`the file for "${subject}" would be over ${MAX_SUBJECT_FILE} bytes`));
      const compact = compactSubjectText(text);
      if (compact === null) return Promise.reject(new Error(`the file for "${subject}" is not a Subject file`));
      // One write at a time, in the order sent, so the last values sent are the ones on disk.
      writing.set(subject, (writing.get(subject) ?? 0) + 1);
      const run = enqueue(async () => {
        const file = fileOf(subject);
        const observed = (text: string | null) => {
          known.set(subject, text);
          // This broadcast replaces the watcher event. Other pages use the edit's time to undo one CLI command
          // in one step, even if this page happened to write the same values.
          return { text, external: text !== compact, writtenAt: text === null ? null : fileTime(file) };
        };
        const currentFile = () => {
          workDirectory(root, work);
          if (!regularOrMissing(file)) throw new Error('expected a regular Subject file, not a symlink');
          commands?.drain();
          const value = readCompact(file);
          if (value === null && fs.existsSync(file)) throw new Error('the Subject file is unreadable');
          return value;
        };
        // A queued page write can outlive the file it read. Only the initial
        // registration has no base and may create a missing file.
        let onDisk = currentFile();
        // A conflict reply is itself a broadcast. Do not send the first
        // rename of a command while another rename can still roll it back.
        if ((onDisk === compact || (base !== undefined && base !== onDisk)) && publicationPending(dir)) {
          onDisk = await publishSubjects(dir, currentFile);
        }
        if (base !== undefined && base !== onDisk) return observed(onDisk);
        if (onDisk === compact) {
          // An identical write tells us what this page saw, but sends nothing to the other pages.
          if (known.get(subject) !== compact) known.delete(subject);
          return null;
        }
        await fs.promises.mkdir(dir, { recursive: true });
        workDirectory(root, work);
        // Pretty, with a trailing newline, for readable diffs; written whole and renamed into place, so a reader
        // (the watcher, git, an agent) never sees half a file.
        const temp = `${file}.${randomUUID()}.tmp`;
        let published = false;
        try {
          await fs.promises.writeFile(temp, JSON.stringify(JSON.parse(compact), null, 2) + '\n', { flag: 'wx' });
          workDirectory(root, work);
          // Recheck under the same guard as the CLI. Let the page merge any
          // change that landed during staging, including a deletion.
          return await publishSubjects(dir, () => {
            const current = currentFile();
            if (current !== onDisk) return observed(current);
            beforePublish?.();
            fs.renameSync(temp, file);
            published = true;
            known.set(subject, compact);
            return { text: compact, external: false };
          });
        } finally {
          if (!published && safe()) fs.rmSync(temp, { force: true });
        }
      }).finally(() => {
        const left = (writing.get(subject) ?? 1) - 1;
        if (left > 0) writing.set(subject, left);
        else writing.delete(subject);
      });
      // The next task waits for the bookkeeping above too.
      queue = run.then(() => {}, () => {});
      return run;
    },
    writeSeeded({ seeds, edits, gesture }, beforePublish) {
      return enqueue(() => {
        workDirectory(root, work);
        fs.mkdirSync(dir, { recursive: true });
        return publishSubjects(dir, () => {
          const files = take();
          const choice: [string, string, unknown][] = [];
          for (const subject of Object.keys(files).sort()) {
            const seed = seedOf(files[subject].text);
            if (seed) choice.push([subject, ...seed]);
          }
          // The base of an unchanged sibling can still match across a Seed
          // switch. Refuse the whole batch and return one consistent state.
          if (JSON.stringify(choice) !== seeds) return { files };
          for (const { subject, base } of edits) {
            const current = Object.hasOwn(files, subject) ? files[subject] : undefined;
            if (current ? current.text === null || current.text !== base : base !== null) return { files };
            if (!current && fs.lstatSync(fileOf(subject), { throwIfNoEntry: false })) {
              throw new Error('expected a missing Subject file');
            }
          }
          const writtenAt = new Date();
          const writes = edits.filter(edit => edit.text !== edit.base).map(({ subject, text }) => ({
            file: fileOf(subject), text: JSON.stringify(JSON.parse(text), null, 2) + '\n',
          }));
          // Reuse the CLI's staged rename and rollback. Other hosts receive
          // the same complete command before their file watchers reconcile.
          writeFiles(writes, { subjectCount: writes.length, writtenAt, beforePublish() {
            workDirectory(root, work);
            beforePublish?.();
          } });
          for (const { subject, text } of edits) known.set(subject, text);
          if (writes.length) notifyCommand(dir, writes, writtenAt.getTime(), gesture);
          return {
            changes: edits.map(({ subject, text }) => ({ subject, text, writtenAt: writtenAt.getTime() })),
            commandId: gesture ?? randomUUID(),
          };
        });
      });
    },
    snapshot() {
      return enqueue(() => {
        workDirectory(root, work);
        return publicationPending(dir) ? publishSubjects(dir, take) : take();
      });
    },
    owns(file) {
      const resolved = path.resolve(file);
      if (path.dirname(resolved) !== dir || !resolved.endsWith('.json') || !FILE_KEY.test(path.basename(resolved, '.json'))) return false;
      try { return safe() && regularOrMissing(resolved); } catch { return false; }
    },
    changed(file) {
      commands?.drain();
      const subject = path.basename(file, '.json');
      // While this process writes the file, events are its own; the write itself tells the pages.
      if (!this.owns(file) || writing.has(subject)) return null;
      const text = readCompact(file);
      // A file that is there but not a Subject file is likely half-saved by an editor: wait for the next save.
      if (text === null && fs.existsSync(file)) return null;
      if (known.has(subject) && known.get(subject) === text) return null;
      known.set(subject, text);
      return { subject, text, writtenAt: text === null ? null : fileTime(file) };
    },
  };
}

/** A page's request to keep a Subject's file, as both transports carry it (Vite's socket, the dev proxy's POST). */
export type SubjectWrite = { gesture?: string; work: string; from: string | null; subject: string; text: string; base: string | null | undefined };

/** The write in a page's message, or a reason it is not one. */
export function parseSubjectWrite(data: unknown, work = DEFAULT_WORK): SubjectWrite | SeedWrite | string {
  if (!isRecord(data)) return 'not an object';
  if (data.work !== work) return `unknown work ${JSON.stringify(data.work)}`;
  const gesture = typeof data.from === 'string' && Number.isSafeInteger(data.gesture)
    ? 'drag:' + data.from + ':' + data.gesture : undefined;
  if (Array.isArray(data.edits)) {
    if (!data.edits.length || typeof data.from !== 'string' || typeof data.seeds !== 'string') return 'invalid Seed write';
    const edits: Edit[] = [];
    const seen = new Set<string>();
    for (const item of data.edits) {
      if (!isRecord(item) || typeof item.subject !== 'string' || !FILE_KEY.test(item.subject) ||
          seen.has(item.subject.toLowerCase()) || typeof item.text !== 'string' || item.text.length > MAX_SUBJECT_FILE ||
          (item.base !== null && typeof item.base !== 'string')) return 'invalid Subject edit';
      const text = compactSubjectText(item.text);
      if (text === null) return 'invalid Subject file';
      seen.add(item.subject.toLowerCase());
      edits.push({ subject: item.subject, text, base: item.base });
    }
    return { work, from: data.from, seeds: data.seeds, edits, gesture };
  }
  if (typeof data.subject !== 'string' || typeof data.text !== 'string') return 'no subject or text';
  return {
    work,
    subject: data.subject,
    gesture,
    text: data.text,
    from: typeof data.from === 'string' ? data.from : null,
    base: typeof data.base === 'string' || data.base === null ? data.base : undefined,
  };
}

/**
 * Keep a page's write and tell every page: the sender skips its own; a file someone else changed in between goes to
 * every page, the sender included, as a change from outside (`from: null`).
 */
export function keepSubjectWrite(
  files: SubjectFiles,
  write: SubjectWrite | SeedWrite,
  broadcast: (change: { work: string; from: string | null } &
    (SeedPublication | { subject: string; text: string | null; writtenAt?: number | null; commandId?: string })) => void,
  onError: (message: string) => void,
): void {
  if ((write.work ?? DEFAULT_WORK) !== files.work) return onError('the write names another Work');
  if ('edits' in write) {
    files.writeSeeded(write).then(result => {
      broadcast({ work: files.work, from: 'files' in result ? null : write.from, ...result });
    }, error => {
      onError(`couldn't keep the values for "${files.work}": ${error instanceof Error ? error.message : error}`);
      answerSubjectSync(files, write, snapshot => broadcast({ work: files.work, from: null, files: snapshot.files }), onError);
    });
    return;
  }
  files.write(write.subject, write.text, write.base).then((written) => {
    if (written) broadcast({
      work: files.work,
      from: written.external ? null : write.from,
      subject: write.subject,
      text: written.text,
      writtenAt: written.writtenAt,
      ...(!written.external && write.gesture ? { commandId: write.gesture } : {}),
    });
  }, (error) => {
    // The file watcher ignored events while this write was pending. A failed
    // write has no acknowledgement to carry that edit to the other pages.
    if (files.safe() && FILE_KEY.test(write.subject)) {
      const file = path.join(files.dir, write.subject + '.json');
      const change = files.changed(file);
      if (change) broadcast({ work: files.work, from: null, ...change });
      else if (write.base === null && !fs.existsSync(file)) {
        // A deletion previously announced to other pages doesn't confirm
        // the absence to the page that just tried to create this file.
        broadcast({ work: files.work, from: null, subject: write.subject, text: null });
      }
    }
    onError(`couldn't keep the values of "${write.subject}": ${error instanceof Error ? error.message : error}`);
  });
}

/**
 * Answer a page's SUBJECT_SYNC_EVENT: every Subject file as it is now, addressed to that page. `reply` must go out on
 * the same channel, in order, as the confirmations of the page's writes (`keepSubjectWrite`'s broadcast). Those go out
 * as each write settles, before the queue moves on to the snapshot; were one to come after the answer instead, the
 * page would take its own write as a change from elsewhere, which its merge leaves as it is.
 */
export function answerSubjectSync(files: SubjectFiles, data: unknown, reply: (snapshot: { work: string; to: string; files: SubjectSnapshot }) => void, onError: (message: string) => void): void {
  if (!isRecord(data) || data.work !== files.work || typeof data.from !== 'string') return;
  const to = data.from;
  files.snapshot().then((snapshot) => reply({ work: files.work, to, files: snapshot }), (error) => {
    onError(`couldn't read the Subject files for a page: ${error instanceof Error ? error.message : error}`);
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
