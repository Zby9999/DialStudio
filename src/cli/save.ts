// `dialstudio save <subject>... | --all` (Ticket #15): make current values the code's new defaults. Saving is the
// one explicit operation that changes defaults (GLOSSARY: Save), and the one use of the source writer (docs/adr/0002):
// nothing else in Dialstudio writes a default into the source.
//
// For each Subject, every value that differs from its default (as the Subject file has them) is written into the
// source where the Subject is declared, by the same writer as the sidebar's Save changes (src/source): only the
// default's literal changes, the rest of the file stays as it was. A pair's two values and its lock are written
// together or not at all. The Subject file's `defaults` then take the written values, so they say what the source
// declares; its values do not change. A running page follows the source as a hot update (or a reload), and finds
// its values already at their new defaults.
//
// A value whose declaration can't be written (built by a function, read from a name other code reads too, an
// uploaded image, ...) is reported on a line of its own with the reason, and the command exits 1: nothing is
// skipped silently. Its default stays what it was, in the source and in the file.
import { checkRuleEdit } from '../host/seed-rules';
import { currentSeed, provisional } from './seed';
import { saveable, seedRuleEdit, type SeedRules } from '../seed';
import path from 'node:path';
import { applyToSource, type ApplyEdit, type ApplyResultEntry, type WireControl } from '../source';
import { DECLARING, Loader, findCallSites, lineOf } from '../source/module';
import { CHANGED } from '../source/panel';
import { lockState } from '../pair';
import { createFsHost } from '../writer/host';
import { CommandError, checkUnchanged, findSubject, isRecord, sameJson, writeSubjectChanges, type Control, type Json, type Subject, type Work } from './subjects';

export const SAVE_USAGE = `  dialstudio save <subject>... | --all [--json]     make current values the code's defaults: write them into the
                                                    source where they are declared; each value that can't be
                                                    written is reported with why (exit code 1)`;

/** `lock`: the value is a pair's lock, shown as locked or unlocked. */
type Saved = { path: string; from: Json; to: Json; lock?: true; note?: string; file?: string; line?: number };
type NotSaved = { path: string; from: Json; to: Json; lock?: true; reason: string };
type Report = { subject: string; label: string | null; files: string[]; saved: Saved[]; notSaved: NotSaved[] };

/** The report, and how many values were not saved (the command exits 1 when any were not). */
export async function save(work: Work, subjects: Subject[], args: string[], json: boolean): Promise<{ out: string; notSaved: number }> {
  const usage = 'usage: dialstudio save <subject>... | --all';
  const all = args.includes('--all');
  const names = args.filter((arg) => arg !== '--all');
  for (const arg of names) {
    if (arg.startsWith('--')) throw new CommandError(`unknown option ${arg}; ${usage}`, 2);
    if (arg.includes('.')) throw new CommandError(`save takes Subjects, not controls: a Subject's values are saved together (dialstudio save ${arg.split('.')[0]})`, 2);
  }
  if (all === names.length > 0) throw new CommandError(names.length ? `name Subjects or --all, not both; ${usage}` : `name the Subjects to save, or --all; ${usage}`, 2);
  const targets = all ? subjects : [...new Set(names)].map((key) => findSubject(subjects, key));
  if (!targets.length) return { out: 'no Subjects yet: open the page with the dev server once so they get files\n', notSaved: 0 };

  for (const target of targets) {
    if (currentSeed(target)?.pending) throw new CommandError(`${target.key}: Seed derive pending. Open the page to finish calculation before Save.`);
  }
  const reports: Report[] = [];
  // One Subject at a time, each written before the next is read: two Subjects may be declared in one file.
  for (const subject of targets) reports.push(await saveSubject(work, subject));
  const notSaved = reports.reduce((sum, report) => sum + report.notSaved.length, 0);
  if (json) return { out: JSON.stringify(reports) + '\n', notSaved };
  return { out: reports.map(reportText).join(''), notSaved };
}

/** The closing line when some values were not saved: `error: 2 values were not saved; …`. */
export function notSavedError(count: number): string {
  const one = count === 1;
  return `error: ${count} value${one ? ' was' : 's were'} not saved; ${one ? 'its default stays as it was' : 'their defaults stay as they were'} (see "not saved" above)\n`;
}

async function saveSubject(work: Work, subject: Subject): Promise<Report> {
  const project = work.root;
  const report: Report = { subject: subject.key, label: subject.label, files: [], saved: [], notSaved: [] };
  const values = subject.file.values;
  const defaults = isRecord(subject.file.defaults) ? subject.file.defaults : {};
  // The values that differ from their defaults, in the order the code declares them (a pair's lock, then its values).
  const state = currentSeed(subject);
  const changed = declarationOrder(subject).filter(({ key, type }) => key in values &&
    saveable(type === 'seed', values[key], defaults[key] ?? null, state?.generated[key] ?? defaults[key] ?? null, sameJson));
  const seed = subject.controls.find(c => c.type === 'seed');
  const rules = seed && seedRuleEdit(seed.key, seed.declared?.rules, subject.file.seedRules as SeedRules | undefined);
  if (!changed.length && !rules) return report;
  const change = (control: Control) => ({ path: control.path, from: defaults[control.key] ?? null, to: values[control.key], ...(control.type === 'pair' ? { lock: true as const } : {}) });
  const notSaved = (control: Control, reason: string) => report.notSaved.push({ ...change(control), reason });
  if (subject.label === null) {
    for (const control of changed) notSaved(control, 'the Subject file has no declaration yet; open the page with the dev server once so it records one, then save again');
    return report;
  }

  const edits: ApplyEdit[] = [];
  const controls = new Map<string, Control>();
  for (const control of changed) {
    if (!(control.key in defaults)) {
      notSaved(control, 'the Subject file has no default for it; open the page with the dev server once so it records the defaults, then save again');
      continue;
    }
    edits.push({ path: control.key, value: values[control.key], expected: defaults[control.key], control: wireControlFromFile(control) });
    controls.set(control.key, control);
  }
  if (rules) edits.push(rules);
  if (!edits.length) return report;

  const host = createFsHost(project);
  const realRoot = host.files.realRoot;
  const checkRules = (edit: ApplyEdit) => checkRuleEdit(project, path.basename(work.dir), subject.key, edit);
  const result = await applyToSource({ kind: 'panel', name: subject.label, id: subject.key, defaults: { ...defaults }, edits }, host, checkRules);
  const where = (file: string) => relative(project, realRoot, file);
  let entries: ApplyResultEntry[] = result.results;
  // A timeline with an id has a Subject file too, but its dock's Save changes is what saves it.
  const timeline = result.site ? null : await timelineSite(host, subject.key);
  if (timeline) {
    const why = `a timeline (useDialTimeline or createDialTimeline, ${where(timeline.file)}:${timeline.line}): save it with Save changes in the timeline dock; dialstudio save writes Subjects declared with useDialKit or createDialKit`;
    entries = entries.map((entry) => ({ path: entry.path, status: 'skipped', reason: why }));
    result.site = timeline;
  }
  const written = entries.filter((entry) => entry.status === 'written');
  const savedRules = rules && written.some(entry => entry.path === rules.path);
  const nextDefaults: Record<string, Json> = { ...defaults };
  for (const entry of written) if (entry.path !== rules?.path) nextDefaults[entry.path] = values[entry.path];
  // The declaration the file mirrors names a pair's starting lock state, which is the lock's default.
  const declared = structuredClone(subject.file.declared);
  for (const entry of written) {
    const mirrored = isRecord(declared) && isRecord(declared.controls) ? declared.controls[entry.path] : undefined;
    if (controls.get(entry.path)?.type === 'pair' && isRecord(mirrored) && mirrored.lock !== undefined) mirrored.lock = lockState(values[entry.path]);
  }
  if (written.length) {
    try {
      const file: Subject['file'] = { ...subject.file, defaults: nextDefaults, ...(declared === undefined ? {} : { declared }) };
      if (seed && savedRules) {
        const mirrored = (declared as { controls: Record<string, Record<string, Json>> }).controls[seed.key];
        delete file.seedRules;
        if (Object.keys(rules.value).length) {
          mirrored.rules = rules.value as Json;
          mirrored.ruleVersion = 1;
        } else {
          delete mirrored.rules;
          if (!mirrored.hasDerive) {
            delete mirrored.ruleVersion;
            delete file.seedState;
          }
        }
      }
      // A member rule mirrors to its partner only while the declaration
      // starts locked. Reconcile untouched members as a hot update would.
      if (state && written.some(entry => controls.get(entry.path)?.type === 'pair')) {
        const next = provisional(file, values);
        if (next && !next.pending) {
          file.seedState = next;
          file.values = { ...values };
          for (const key of new Set([...Object.keys(state.generated), ...Object.keys(next.generated)])) {
            if (sameJson(values[key], state.generated[key] ?? defaults[key])) {
              file.values[key] = next.generated[key] ?? nextDefaults[key];
            }
          }
        }
      }
      const edit = { file: subject.filePath, text: JSON.stringify(file, null, 2) + '\n' };
      await writeSubjectChanges(work, [edit], () => {
        if (savedRules) checkRules(rules);
        checkUnchanged(subject, `saving ${subject.key}`);
      }, { host, sources: result.files });
      subject.file = file;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      entries = entries.map((entry) => (entry.status === 'written' ? { path: entry.path, status: 'skipped', reason } : entry));
    }
  }

  const strip = (text: string | undefined) => text && [realRoot, project].reduce((out, dir) => out.split(dir.replace(/\/?$/, '/')).join(''), text);
  for (const entry of entries) {
    const item = rules && entry.path === rules.path
      ? { path: subject.key + '.' + rules.path, from: rules.expected as Json, to: rules.value as Json }
      : change(controls.get(entry.path)!);
    if (entry.status === 'written') {
      report.saved.push({ ...item, ...(entry.note ? { note: strip(entry.note) } : {}), ...(entry.file ? { file: where(entry.file), line: entry.line } : {}) });
    } else report.notSaved.push({ ...item, reason: cliReason(subject, strip(entry.reason) ?? 'nothing to write') });
  }
  const files = new Set(report.saved.map((entry) => entry.file).filter((file): file is string => !!file));
  report.files = files.size ? [...files] : result.site ? [where(result.site.file)] : [];
  return report;
}

/** Where a timeline with this `id` is declared, if one is. */
async function timelineSite(host: ReturnType<typeof createFsHost>, key: string): Promise<{ file: string; line: number } | null> {
  const loader = new Loader(host);
  for (const file of await host.candidates()) {
    const text = host.read(file) as string | null;
    if (text === null || !DECLARING.test(text)) continue;
    const mod = await loader.preload(file);
    const site = mod && findCallSites(loader, mod).find((candidate) => candidate.kind === 'timeline' && candidate.id === key);
    if (site) return { file, line: lineOf(mod.text, site.node.start) };
  }
  return null;
}

/** A Subject's controls in the order its code declares them, each pair's own control (its lock) before its values. */
function declarationOrder(subject: Subject): Control[] {
  const byKey = new Map(subject.controls.map((control) => [control.key, control]));
  return subject.keys.flatMap((key) => {
    const control = byKey.get(key);
    if (!control) return [];
    if (control.type !== 'pair') return [control];
    const members = (control.declared?.keys ?? []).map((member) => byKey.get(member)).filter((member): member is Control => !!member);
    // A pair without a lock has no value of its own.
    return control.declared?.lock ? [control, ...members] : members;
  });
}

/** What the writer needs of a control, from the declaration the page mirrored into the Subject file. */
function wireControlFromFile(control: Control): WireControl {
  const declared = control.declared;
  if (control.pair !== null) return { type: 'slider', min: declared?.min, max: declared?.max, step: declared?.step, pair: control.pair };
  if (!declared) return { type: 'unknown' };
  switch (declared.type) {
    case 'slider':
      return { type: 'slider', min: declared.min, max: declared.max, step: declared.step };
    case 'select':
    case 'image':
      return { type: declared.type, options: declared.options };
    default:
      return { type: declared.type };
  }
}

/** The writer speaks of "the page"; on the command line the page is the Subject file it last wrote. */
function cliReason(subject: Subject, reason: string): string {
  if (reason.startsWith(CHANGED)) {
    return `the source no longer declares the default the Subject file has (the code changed since the page last ran); open the page with the dev server once so it records the code's defaults, then save again`;
  }
  if (/^no panel named ".*" was found/.test(reason)) {
    return `no declaration of the Subject "${subject.key}" in the source (useDialKit or createDialKit with { id: '${subject.key}' })`;
  }
  if (/^".*" is declared \d+ times/.test(reason)) return reason.replace(/give the one on this page a unique `id` option$/, 'save it in the source by hand');
  // The writer names a pair's value by its key, as the page does; here every value is named `<subject>.<key>`.
  return reason.replace(/^saved only together with (\S+)/, `saved only together with ${subject.key}.$1`);
}

function reportText(report: Report): string {
  const name = report.label === null ? report.subject : `${report.subject} ${JSON.stringify(report.label)}`;
  const total = report.saved.length + report.notSaved.length;
  if (!total) return `${name}: nothing to save, every value is its default\n`;
  const count = report.notSaved.length ? `${report.saved.length} of ${total}` : String(total);
  const files = report.files.length ? ` (${report.files.join(', ')})` : '';
  const head = `${name}: saved ${count} value${total === 1 ? '' : 's'}${files}\n`;
  const change = (entry: Saved | NotSaved) => `${entry.path} ${show(entry, entry.from)} → ${show(entry, entry.to)}`;
  const saved = report.saved.map((entry) => `  ${change(entry)}${entry.note ? ` (${entry.note})` : ''}\n`);
  const notSaved = report.notSaved.map((entry) => `  not saved: ${change(entry)}: ${entry.reason}\n`);
  return head + saved.join('') + notSaved.join('');
}

/** A value as the output shows it: JSON, a pair's lock as locked or unlocked, a long one cut short. */
function show(entry: Saved | NotSaved, value: Json): string {
  if (entry.lock) return lockState(value);
  const text = JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

/** A path relative to the project, given as the writer gives it (real paths) or as found. */
function relative(project: string, realRoot: string, file: string): string {
  for (const base of [realRoot, project]) {
    const rel = path.relative(base, file);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel.split(path.sep).join('/');
  }
  return file;
}
