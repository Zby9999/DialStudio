// The selected Work's Subject files, as the command line sees them: read, checked, written.
// Each file is `dialstudio/works/<work>/<subject>.json` (docs/adr/0002); `declared` in it is the page's
// mirror of what the code declares (DeclaredSubject), which is what values are checked against, and
// `structure` holds Sections, labels and hints (src/store/structure.ts, docs/adr/0003).
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { WritingHost } from '../host/shared';
import { isSeed, SEED_RANGE } from '../seed';
import { parseColor } from '../color';
import { tokenNameOf, tokenReference } from '../color-reference';
import { roundValue } from '../numeric';
import { parseRetired } from '../store/retired';
import { arrange, isArchived, sectionByKey, type SectionData } from '../store/structure';
import { loadStudio, workDirectory } from '../studio/manifest';
import { DEFAULT_WORK, FILE_KEY, STUDIO_DIR, type DeclaredControl, type DeclaredSubject } from '../writer/protocol';
import { publishSubjects } from '../writer/subject-publication';
import { notifyCommand } from '../writer/live-commands';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** One control as listed: declared, or inferred from its default when the Subject has no declaration yet. */
export type Control = {
  /** The control's path inside its Subject (`layout.gap`). */
  key: string;
  /** `subject.key`, the name every command takes. */
  path: string;
  /** From the Subject's structure; null when it has none. */
  label: string | null;
  hint: string | null;
  /** The label of the Section it is in, or null. */
  section: string | null;
  /** A declared control type, or for an undeclared one the JSON type of its default. */
  type: DeclaredControl['type'] | 'number' | 'boolean' | 'string' | 'object';
  value: Json;
  default: Json;
  declared: DeclaredControl | null;
  /** For one value of a paired control (src/pair.ts): the pair's key. It is named like a control but placed with its pair. */
  pair: string | null;
};

export type Subject = {
  key: string;
  /** Declared in code with the key; null when the page has not written the declaration yet. */
  label: string | null;
  /** In the order the sidebar shows them: those in no Section first, then each Section's. */
  controls: Control[];
  /** Control keys in the order the code declares them (or the file lists values, with no declaration yet). */
  keys: string[];
  sections: SectionData[];
  /** Archived (Ticket #13): its values apply, the sidebar leaves it out. */
  archived: boolean;
  /**
   * Tuned values of controls that left the code (issue #74), in the file's order, each as a control with the
   * declaration it had (a pair's value as a slider naming its pair). They apply to nothing until the code declares
   * the control again; `mallestudio discard` deletes them.
   */
  retired: Control[];
  /** The file as read, so a write keeps every field it does not change. */
  file: Record<string, Json> & { values: Record<string, Json> };
  filePath: string;
};

export class CommandError extends Error {
  constructor(message: string, readonly code = 1) {
    super(message);
  }
}

/** Source belongs to the project root. Only the Subject files follow the selected Work. */
export type Work = { root: string; dir: string; check(): void };

// A Studio can exist before its first page writes a Subject. An empty manifest
// must not fall through to an enclosing project or an old default directory.
function projectWorks(root: string) {
  const studio = path.join(root, STUDIO_DIR);
  const stat = fs.lstatSync(studio, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw new CommandError(`${studio} must not be a symlink`);
  if (!stat?.isDirectory()) return;
  if (fs.lstatSync(path.join(studio, 'studio.json'), { throwIfNoEntry: false })) {
    return { ids: loadStudio(root, { required: true }).works.map(work => work.id), named: true };
  }
  if (fs.lstatSync(path.join(studio, 'works'), { throwIfNoEntry: false })) return { ids: [DEFAULT_WORK], named: false };
}

export function findWork(from: string, root?: string, requested?: string): Work {
  const start = path.resolve(from, root ?? '.');
  let project = start;
  let studio = projectWorks(project);
  while (!studio) {
    if (root) throw new CommandError(`no dialstudio/works folder in ${start}; open the page with the dev server once so its Subjects get files`);
    if (path.dirname(project) === project) {
      throw new CommandError(`no dialstudio/works folder in ${start} or above it; open the page with the dev server once, or pass --root <project>`);
    }
    project = path.dirname(project);
    studio = projectWorks(project);
  }
  const { ids, named } = studio;
  if (!ids.length) throw new CommandError('no Works in dialstudio/studio.json');
  const id = requested ?? DEFAULT_WORK;
  if (!ids.includes(id)) {
    const choices = ids.join(', ');
    if (!requested) throw new CommandError(`this Studio has no default Work; pass --work <id> (Works: ${choices})`, 2);
    throw new CommandError(`unknown Work ${JSON.stringify(id)} (Works: ${choices})`);
  }
  const dir = workDirectory(project, id);
  function check() {
    const current = projectWorks(project);
    if (!current?.ids.includes(id) || (named && !current.named)) {
      throw new CommandError(`Work "${id}" is no longer listed. Run the command again.`);
    }
    workDirectory(project, id);
  }
  return { root: project, dir, check };
}

export function subjectFilePath(work: Work, key: string): string {
  return path.join(work.dir, `${key}.json`);
}

export function subjectLocation(subject: Subject): string {
  return `${STUDIO_DIR}/works/${path.basename(path.dirname(subject.filePath))}/${subject.key}.json`;
}

function fileStat(file: string) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw new CommandError(`${file} must not be a symlink`);
  return stat;
}

/** Read only requested Subjects on the common path. Keep exact directory spelling even on
 * case-insensitive disks. When a key is missing, discover all valid Subjects for suggestions. */
export function readSubjects(work: Work, requested?: ReadonlySet<string>): Subject[] {
  let names: string[];
  try {
    names = fs.readdirSync(work.dir);
  } catch {
    return [];
  }
  const subjects: Subject[] = [];
  if (requested) names = names.filter(name => name.endsWith('.json') && requested.has(name.slice(0, -5)));
  for (const name of names.sort()) {
    const key = name.endsWith('.json') ? name.slice(0, -5) : '';
    if (!FILE_KEY.test(key)) continue;
    const filePath = subjectFilePath(work, key);
    if (!fileStat(filePath)?.isFile()) continue;
    let file: unknown;
    try {
      file = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      continue;
    }
    if (!isRecord(file) || !isRecord(file.values)) continue;
    subjects.push(toSubject(key, file as Subject['file'], filePath));
  }
  return requested && subjects.length !== requested.size ? readSubjects(work) : subjects;
}

function toSubject(key: string, file: Subject['file'], filePath: string): Subject {
  const defaults = isRecord(file.defaults) ? file.defaults : {};
  const declared = readDeclared(file.declared);
  const keys = declared ? Object.keys(declared.controls) : Object.keys(file.values);
  const members = keys.flatMap((control) => pairValueKeys(declared?.controls[control]));
  const retired = parseRetired(file.retired);
  const arrangement = arrange(keys, file.structure, [...members, ...Object.keys(retired)]);
  const sections = sectionByKey(arrangement);
  const ordered = [...arrangement.loose, ...arrangement.sections.flatMap((section) => section.controls)];
  const toControl = (control: string, meta: DeclaredControl | null, section: string | null, pair: string | null): Control => {
    const value = control in file.values ? file.values[control] : defaults[control] ?? null;
    const fallback = defaults[control] ?? value;
    const words = arrangement.words.get(control);
    return {
      key: control,
      path: `${key}.${control}`,
      label: words?.label ?? null,
      hint: words?.hint ?? null,
      section,
      type: meta?.type ?? jsonType(fallback),
      value,
      default: fallback,
      declared: meta,
      pair,
    };
  };
  // A pair is followed by its two values, each a slider over the pair's range.
  const controls = ordered.flatMap((control): Control[] => {
    const meta = declared?.controls[control] ?? null;
    const section = sections.get(control) ?? null;
    const own = toControl(control, meta, section, null);
    if (meta?.type !== 'pair') return [own];
    return [own, ...pairValueKeys(meta).map((member, i) => {
      const [min, max, step] = meta.ranges?.[i] ?? [];
      return toControl(member, { type: 'slider', min, max, step }, section, control);
    })];
  });
  const retiredControls = Object.entries(retired).map(([control, entry]): Control => ({
    ...toControl(control, entry.control ?? null, null, entry.pair ?? null),
    type: entry.control?.type ?? jsonType(entry.value as Json),
    value: entry.value as Json,
    default: (entry.default ?? entry.value) as Json,
  }));
  return { key, label: declared?.label ?? null, controls, keys, sections: arrangement.sections, archived: isArchived(file.structure), retired: retiredControls, file, filePath };
}

/** The value keys of a declared pair; none for anything else. */
function pairValueKeys(meta: DeclaredControl | undefined | null): string[] {
  return meta?.type === 'pair' && Array.isArray(meta.keys) ? meta.keys.filter((key) => typeof key === 'string') : [];
}

function readDeclared(value: unknown): DeclaredSubject | null {
  if (!isRecord(value) || !isRecord(value.controls)) return null;
  return { label: typeof value.label === 'string' ? value.label : '', controls: value.controls as Record<string, DeclaredControl> };
}

function jsonType(value: Json): Control['type'] {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'string') return 'string';
  return 'object';
}

/** Find `subject.control`, or fail with the nearest names. */
export function resolveControl(subjects: Subject[], name: string): { subject: Subject; control: Control } {
  const dot = name.indexOf('.');
  const subject = findSubject(subjects, dot < 0 ? name : name.slice(0, dot));
  if (dot < 0) {
    const example = subject.controls[0] ? `, e.g. ${subject.controls[0].path}` : '';
    throw new CommandError(`"${name}" is a Subject; name a control${example}`);
  }
  const key = name.slice(dot + 1);
  const control = subject.controls.find((candidate) => candidate.key === key);
  if (control) return { subject, control };
  if (subject.retired.some((candidate) => candidate.key === key)) {
    throw new CommandError(`${name} is retired: its control is no longer in the code. It comes back when the code declares it again; mallestudio discard ${name} deletes it`);
  }
  const near = nearest(key, subject.controls.map((candidate) => candidate.key));
  throw new CommandError(near
    ? `${subject.key} has no control "${key}"; did you mean ${subject.key}.${near}?`
    : `${subject.key} has no control "${key}" (see: mallestudio list ${subject.key})`);
}

export function findSubject(subjects: Subject[], key: string): Subject {
  const subject = subjects.find((candidate) => candidate.key === key);
  if (subject) return subject;
  if (!subjects.length) throw new CommandError(`no Subject "${key}": this project has no Subject files yet; open the page with the dev server once`);
  const near = nearest(key, subjects.map((candidate) => candidate.key));
  throw new CommandError(near ? `no Subject "${key}"; did you mean ${near}?` : `no Subject "${key}" (Subjects: ${subjects.map((candidate) => candidate.key).join(', ')})`);
}

/** A name within two edits of `wanted`, or one containing it. */
export function nearest(wanted: string, names: string[]): string | null {
  const lower = wanted.toLowerCase();
  let best: { name: string; distance: number } | null = null;
  for (const name of names) {
    const distance = editDistance(lower, name.toLowerCase());
    if (distance <= 2 && (!best || distance < best.distance)) best = { name, distance };
  }
  return best?.name ?? names.find((name) => name.toLowerCase().includes(lower)) ?? null;
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/**
 * A color set to one of the page's color tokens (Ticket #23), kept as the reference `var(--name)`. The tokens are the
 * ones the page last mirrored into the file (`declared.controls.<key>.tokens`): the command line has no browser.
 */
function parseToken(control: Control, name: string): { value: Json; note?: string } {
  const names = control.declared?.tokens;
  if (!Array.isArray(names)) {
    throw new CommandError(`${control.path}: no color tokens known yet; open the page with the dev server once so it lists them`);
  }
  if (!names.length) throw new CommandError(`${control.path}: the page has no color tokens (no color variables on its root element)`);
  if (!names.includes(name)) {
    const near = nearest(name, names);
    throw new CommandError(near
      ? `${control.path}: the page has no color token ${name}; did you mean ${near}?`
      : `${control.path}: the page has no color token ${name} (tokens: ${names.join(', ')})`);
  }
  return { value: tokenReference(name) };
}

/** The value a command-line argument means for a control, checked; `note` says how it was adjusted. */
export function parseValue(control: Control, text: string): { value: Json; note?: string } {
  const name = control.path;
  const type = control.declared?.type ?? control.type;
  switch (type) {
    case 'seed': {
      const value = Number(text);
      if (!text.trim() || !isSeed(value)) throw new CommandError(`${name} expects ${SEED_RANGE}`);
      return { value };
    }
    case 'slider':
    case 'number': {
      const number = text.trim() === '' ? NaN : Number(text);
      if (!Number.isFinite(number)) throw new CommandError(`${name} expects a number, got ${JSON.stringify(text)}`);
      const declared = control.declared;
      if (!declared || type !== 'slider') return { value: number };
      const { min, max, step } = declared;
      if ((min !== undefined && number < min) || (max !== undefined && number > max)) {
        throw new CommandError(`${name}: ${number} is outside ${min ?? '-∞'}..${max ?? '∞'}`);
      }
      const value = roundValue(number, step ?? 0, min, max);
      return value === number ? { value } : { value, note: `rounded to step ${step}` };
    }
    case 'toggle':
    case 'boolean':
      if (text === 'true' || text === 'false') return { value: text === 'true' };
      throw new CommandError(`${name} expects true or false, got ${JSON.stringify(text)}`);
    case 'select': {
      const options = (control.declared?.options ?? []).map((option) => (typeof option === 'string' ? option : option.value));
      if (options.includes(text)) return { value: text };
      throw new CommandError(`${name}: ${JSON.stringify(text)} is not an option (${options.join(', ')})`);
    }
    case 'color': {
      const value = text.trim();
      const token = tokenNameOf(value);
      if (token) return parseToken(control, token);
      if (parseColor(value)) return { value };
      throw new CommandError(`${name}: ${JSON.stringify(text)} is not a color (use #rrggbb, rgb(), hsl() or oklch())`);
    }
    case 'text':
    case 'image':
    case 'string':
      return { value: text };
    case 'pair': {
      // A pair's own value is its lock; its two values are set by their own keys.
      const members = pairValueKeys(control.declared).map((member) => `${control.path.slice(0, -control.key.length)}${member}`);
      if (!control.declared?.lock) throw new CommandError(`${name} has no lock; set its values: ${members.join(', ')}`);
      if (text === 'locked' || text === 'true') return { value: true };
      if (text === 'unlocked' || text === 'false') return { value: false };
      throw new CommandError(`${name} is a pair: set its lock to locked or unlocked, or set its values: ${members.join(', ')}`);
    }
    case 'transition': {
      const value = parseJson(text);
      if (value !== undefined && isTransition(value)) return { value };
      throw new CommandError(`${name} expects a transition as JSON, e.g. {"type":"spring","visualDuration":0.3,"bounce":0.2}`);
    }
    default: {
      const value = parseJson(text);
      if (value === undefined || jsonType(value) !== jsonType(control.default)) {
        throw new CommandError(`${name} expects JSON like its default ${JSON.stringify(control.default)}`);
      }
      return { value };
    }
  }
}

function parseJson(text: string): Json | undefined {
  try {
    return JSON.parse(text) as Json;
  } catch {
    return undefined;
  }
}

export function isTransition(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const finite = (part: unknown) => typeof part === 'number' && Number.isFinite(part);
  if (value.type === 'easing') return finite(value.duration) && Array.isArray(value.ease) && value.ease.length === 4 && value.ease.every(finite);
  return value.type === 'spring' && ['stiffness', 'damping', 'mass', 'visualDuration', 'bounce'].every((part) => value[part] === undefined || finite(value[part]));
}

export type StageSubjectEdit = (subject: Subject, file: Subject['file'], what: string, selecting?: boolean) => void;

// Organizing an old Subject may materialize missing sections and controls.
// If the last step cancels the edit, keep the original shape and field order.
function comparableStructure(structure: Json | undefined) {
  return { sections: [], controls: {}, ...(isRecord(structure) ? structure : {}) };
}

/** Validate every step against the previous step's result. Publish only the last
 * file per Subject, after checking that no page edited a touched file meanwhile. */
export function planEdits(work: Work, batchSubjects?: Subject[]) {
  const applied = new Map<string, { original: Subject; file: Subject['file']; what: string }>();
  let wholeWork = false;
  const stage: StageSubjectEdit = (subject, file, what, selecting) => {
    if (selecting) wholeWork = true;
    const original = applied.get(subject.key)?.original ?? subject;
    applied.set(subject.key, { original, file, what });
    if (batchSubjects) batchSubjects[batchSubjects.indexOf(subject)] = toSubject(subject.key, file, subject.filePath);
  };
  async function commit() {
    const writes: FileEdit[] = [];
    const values: FileEdit[] = [];
    for (const { original, file } of applied.values()) {
      const initial = original.file.structure;
      if (initial !== file.structure && isDeepStrictEqual(comparableStructure(initial), comparableStructure(file.structure))) {
        if (initial === undefined) delete file.structure;
        else file.structure = initial;
      }
      if (sameJson(file, original.file)) continue;
      const edit = { file: original.filePath, text: JSON.stringify(file, null, 2) + '\n' };
      writes.push(edit);
      if (!sameJson(file.values, original.file.values) || !sameJson(file.seedState, original.file.seedState) ||
          !sameJson(file.seedRules, original.file.seedRules)) values.push(edit);
    }
    await writeSubjectChanges(work, writes, () => {
      // A half-written or newly registered sibling must not remain on
      // the old Seed. Check membership under the same guard as the files.
      if (wholeWork) for (const name of fs.readdirSync(work.dir)) {
        const key = name.endsWith('.json') ? name.slice(0, -5) : '';
        if (FILE_KEY.test(key) && !applied.has(key)) {
          throw new CommandError(`${name} is new or unreadable. Retry the Seed selection after the file is complete.`);
        }
      }
      for (const { original, what } of applied.values()) checkUnchanged(original, what);
    }, { values });
  }
  return { stage, commit };
}

export type FileEdit = { file: string; text: string };

/** Subject files go first, followed by any source edits. Keep the same guard
 * through the last rename and use one timestamp for the command's values. */
export async function writeSubjectChanges(
  work: Work, subjects: FileEdit[], beforePublish: () => void,
  changes: { host: WritingHost; sources: FileEdit[] } | { values: FileEdit[] },
) {
  const sources = 'sources' in changes ? changes.sources : [];
  if (!subjects.length && !sources.length) return;
  const { dir } = work;
  if ('host' in changes) changes.host.checkSources(sources);
  work.check();
  fs.mkdirSync(dir, { recursive: true });
  await publishSubjects(dir, () => {
    work.check();
    const writtenAt = new Date();
    writeFiles([...subjects, ...sources], {
      subjectCount: subjects.length,
      writtenAt,
      beforePublish() {
        work.check();
        beforePublish();
        if ('host' in changes) changes.host.checkSources(sources);
      },
    });
    if ('values' in changes && changes.values.length) notifyCommand(dir, changes.values, writtenAt.getTime());
  }, sources.length ? work.root : undefined);
}

/** Refuse to write a Subject's file that a running page (a drag) wrote since the command read it. */
export function checkUnchanged(subject: Subject, what: string): void {
  let now: Json = null;
  try {
    if (fileStat(subject.filePath)?.isFile()) now = JSON.parse(fs.readFileSync(subject.filePath, 'utf8')) as Json;
  } catch {
    // Gone or unreadable: it changed.
  }
  // Key order in a declaration can affect the sidebar. Preserve any such edits.
  if (JSON.stringify(now) !== JSON.stringify(subject.file)) throw new CommandError(`${subjectLocation(subject)} changed while ${what}; nothing was written, run the command again`);
}

export function sameJson(a: Json, b: Json): boolean {
  return a === b || (a !== null && typeof a === 'object' && isDeepStrictEqual(a, b));
}

export function isRecord(value: unknown): value is Record<string, Json> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Write several files as one change: each is written aside first, then all are renamed into place. A failure while
 * writing aside leaves every file as it was; a failure while renaming puts back the ones already renamed. Each file
 * keeps its permissions. Used when one command changes source and a Subject file together.
 */
export function writeFiles(writes: FileEdit[], options?: { subjectCount: number; writtenAt: Date; beforePublish(): void }): void {
  const staged: { file: string; temp: string; before: string | null }[] = [];
  try {
    for (const { file, text } of writes) {
      const existing = fileStat(file);
      const before = existing ? fs.readFileSync(file, 'utf8') : null;
      const temp = `${file}.${process.pid}.tmp`;
      if (!existing) fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(temp, text, { flag: 'wx' });
      staged.push({ file, temp, before });
      if (options && staged.length <= options.subjectCount) fs.utimesSync(temp, options.writtenAt, options.writtenAt);
      if (existing) fs.chmodSync(temp, existing.mode & 0o7777);
    }
    options?.beforePublish();
  } catch (error) {
    for (const { temp } of staged) fs.rmSync(temp, { force: true });
    throw error;
  }
  const done: typeof staged = [];
  try {
    for (const entry of staged) {
      fs.renameSync(entry.temp, entry.file);
      done.push(entry);
    }
  } catch (error) {
    for (const { file, before } of done) {
      if (before === null) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, before);
    }
    for (const { temp } of staged) fs.rmSync(temp, { force: true });
    throw error;
  }
}
