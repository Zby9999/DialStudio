// The plan of `mallestudio migrate` (issue #32): what each DialKit panel becomes, as a file people and agents edit
// (`dialstudio/migrate-plan.json`). The command fills in what it can work out: Subject keys from panel ids, English
// keys from the code, Sections from folders, short labels with the full one kept as the hint, a split by meaning
// where a Subject or a Section would be over capacity (group.ts). What it cannot work out it leaves empty or
// undecided ("?") and reports; a run with
// nothing left to decide writes. Entries keep the plan's order: a Subject's Sections and controls come in the order
// its entries are listed.
import { FILE_KEY } from '../../writer/protocol';
import { estimateLabelWidth, isOverLimit, LABEL_LIMITS, type LabelKind } from '../../label-limits';
import { isPlaybackName } from '../../playbar/names';
import { MAX_CONTROLS_PER_SECTION, MAX_SECTIONS_PER_SUBJECT } from '../../capacity';
import { splitByMeaning, UNDECIDED, type Hints } from './group';
import { isRecord } from '../subjects';
import { leaves, type ExportedControl, type ExportedPanel } from './export';

export const PLAN_FILE = 'dialstudio/migrate-plan.json';

/** What one DialKit control becomes. */
export type PlannedControl =
  /** `subject` or `section` UNDECIDED ("?"): left for a person or an agent to decide; nothing is written until then. */
  | { subject: string; key: string; section: string | null; label: string; hint?: string }
  /** A play or replay button: it leaves the sidebar, and the title bar's replay calls what it called. */
  | { replay: true }
  /** A control Dialstudio has no counterpart for (DialKit's pad): it is left out, and reported. */
  | { drop: string };

export type PlannedPanel = {
  /** The panel's name in DialKit, for reference. */
  name: string;
  /** The Subjects it becomes, key to English label. */
  subjects: Record<string, string>;
  /**
   * Why the command put controls together as it did where the panel was over capacity, by Subject key or
   * `<subject>/<Section>`. For the person reading the plan; nothing reads it back.
   */
  reasons?: Record<string, string>;
  /** By DialKit path. */
  controls: Record<string, PlannedControl>;
};

export type Plan = { version: 1; panels: Record<string, PlannedPanel> };

export const KEY = /^[A-Za-z][A-Za-z0-9_]*$/;
/** A key a Subject file can be named by and code can read: letters, digits and _, starting with a letter. */
const isKey = (key: string) => FILE_KEY.test(key) && KEY.test(key);
const ENGLISH = /^[\x20-\x7e]*$/;

/** What the command did for the person to check, one line each. */
export type Notes = string[];

/**
 * A plan for `panels`, keeping every decision already in `previous` (a panel planned before keeps its entry as it
 * is; its controls missing from the plan are added). `suggested` are English keys read off the code, and `hints` what
 * else the code tells about each control (what it applies the value to), by panel id.
 */
export function makePlan(panels: ExportedPanel[], previous: unknown, suggested: Map<string, Map<string, string>>, hints: Map<string, Hints>, notes: Notes): Plan {
  const plan: Plan = { version: 1, panels: {} };
  const before = isRecord(previous) && isRecord(previous.panels) ? (previous.panels as unknown as Record<string, PlannedPanel>) : {};
  const taken = new Set<string>();
  for (const panel of panels) for (const key of Object.keys(before[panel.id]?.subjects ?? {})) taken.add(key);
  for (const panel of panels) {
    const old = before[panel.id];
    if (old && isRecord(old.controls) && isRecord(old.subjects)) {
      const fresh = proposePanel(panel, Object.keys(old.subjects)[0] ?? '', suggested.get(panel.id), hints.get(panel.id), new Set(), []);
      // A control new to the plan goes where the fresh proposal puts it, unless the plan has no such Subject now.
      for (const [p, entry] of Object.entries(fresh.controls)) {
        if (p in old.controls) continue;
        old.controls[p] = placed(entry) && !(entry.subject in old.subjects) ? { ...entry, subject: UNDECIDED } : entry;
      }
      plan.panels[panel.id] = old;
      continue;
    }
    const key = uniqueKey(subjectKey(panel.id), taken);
    plan.panels[panel.id] = proposePanel(panel, key, suggested.get(panel.id), hints.get(panel.id), taken, notes);
    for (const k of Object.keys(plan.panels[panel.id].subjects)) taken.add(k);
  }
  return plan;
}

/** `glass-hero-2` → `glassHero`; `section-title-zh` → `sectionTitle`. */
export function subjectKey(id: string): string {
  const words = id.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
  while (words.length > 1 && /^(\d+|zh|cn|en|v\d+)$/i.test(words[words.length - 1])) words.pop();
  const key = words.map((w, i) => (i ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('');
  return isKey(key) ? key : '';
}

function uniqueKey(key: string, taken: Set<string>): string {
  if (!key) return key;
  let candidate = key;
  for (let n = 2; taken.has(candidate); n++) candidate = `${key}${n}`;
  return candidate;
}

/** The panel's name when it is an English label that fits, else the key in words (`sectionTitle` → "Section title"). */
function subjectLabel(name: string, key: string): string {
  const fits = (label: string) => !!label.trim() && ENGLISH.test(label) && !isOverLimit('subject', estimateLabelWidth(label));
  if (fits(name)) return name;
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  const label = words.charAt(0).toUpperCase() + words.slice(1);
  return key && fits(label) ? label : '';
}

/**
 * A label that fits its kind: as DialKit showed it, or, when that is too wide, the part before an explanation in
 * brackets, with the whole kept as the hint. Otherwise the label as it was, which the check then reports.
 */
export function fitLabel(label: string, kind: LabelKind): { label: string; hint?: string } {
  const fits = (text: string) => !!text && !isOverLimit(kind, estimateLabelWidth(text));
  if (fits(label)) return { label };
  const m = /^(.*?)\s*[（(].*[)）]\s*(.*)$/.exec(label);
  const short = m ? `${m[1]}${m[2]}`.trim() : '';
  if (fits(short)) return { label: short, hint: label };
  return { label, hint: label };
}

function proposePanel(panel: ExportedPanel, key: string, suggested: Map<string, string> | undefined, hints: Hints | undefined, taken: Set<string>, notes: Notes): PlannedPanel {
  const entries: [string, PlannedControl][] = [];
  const used = new Set<string>();
  const all = leaves(panel.controls);
  const leafKeys = new Map<string, number>();
  for (const { control } of all) {
    const leaf = control.path.split('.').pop()!;
    leafKeys.set(leaf, (leafKeys.get(leaf) ?? 0) + 1);
  }
  for (const { control, folder, written } of all) {
    if (control.type === 'action' && (isPlaybackName(control.path.split('.').pop()!) || isPlaybackName(control.label))) {
      entries.push([control.path, { replay: true }]);
      continue;
    }
    if (control.type === 'pad') {
      entries.push([control.path, { drop: 'a pad has no counterpart: declare a pair (two values in one row) in its place, see the reference under Pairs' }]);
      continue;
    }
    const leaf = control.path.split('.').pop()!;
    // The leaf's own key when it is English and unique in the panel, else what the code suggests, else the
    // folder's key and the leaf's together when both are English.
    const parts = control.path.split('.');
    let proposal = KEY.test(leaf) && leafKeys.get(leaf) === 1 ? leaf
      : suggested?.get(control.path) ?? (parts.every((p) => KEY.test(p)) ? parts.map((p, i) => (i ? p.charAt(0).toUpperCase() + p.slice(1) : p)).join('') : '');
    if (proposal && used.has(proposal)) proposal = '';
    if (proposal) used.add(proposal);
    // A key that is not an English identifier is the label people saw, as written; an English one, in DialKit's words.
    const words = fitLabel(KEY.test(written) || control.type === 'action' ? control.label : written, control.type === 'action' ? 'button' : 'control');
    const section = folder === null ? null : fitLabel(folder, 'section').label;
    entries.push([control.path, { subject: key, key: proposal, section, label: words.label, ...(words.hint ? { hint: words.hint } : {}) }]);
  }
  const subjects: Record<string, string> = { [key]: subjectLabel(panel.name, key) };
  const items = entries.flatMap(([path, entry]) => (placed(entry) ? [{ path, ...entry }] : []));
  const split = splitByMeaning(panel.id, key, subjects, items, hints ?? {}, taken);
  notes.push(...split.notes);
  const controls = Object.fromEntries(entries);
  for (const { path, subject, section } of items) Object.assign(controls[path], { subject, section });
  return { name: panel.name, subjects, ...(Object.keys(split.reasons).length ? { reasons: split.reasons } : {}), controls };
}

type Placed = Extract<PlannedControl, { subject: string }>;
/** An entry that puts the control in a Subject (not replay, not dropped). */
export const isPlaced = (entry: PlannedControl): entry is Placed => 'subject' in entry;
const placed = isPlaced;

/**
 * Everything in the plan that stops it from being written, one line each, `<panel> <path>: <why>`. The panels say
 * which entries are buttons, whose labels have the shorter limit.
 */
export function checkPlan(plan: Plan, panels: ExportedPanel[]): string[] {
  const problems: string[] = [];
  const owner = new Map<string, string>();
  for (const [id, panel] of Object.entries(plan.panels)) {
    const subjectKeys = Object.keys(panel.subjects ?? {});
    const buttons = new Set(leaves(panels.find((p) => p.id === id)?.controls ?? []).filter(({ control }) => control.type === 'action').map(({ control }) => control.path));
    for (const [key, label] of Object.entries(panel.subjects ?? {})) {
      if (!isKey(key)) problems.push(`${id}: the Subject key ${JSON.stringify(key)} is not a key (letters, digits and _, starting with a letter)`);
      else if (owner.has(key)) problems.push(`${id}: the Subject key ${JSON.stringify(key)} is also one of ${owner.get(key)}'s; give one of them another`);
      else owner.set(key, id);
      if (!label || !ENGLISH.test(label)) problems.push(`${id}: Subject ${key} needs an English label`);
      else if (isOverLimit('subject', estimateLabelWidth(label))) problems.push(`${id}: the Subject label ${JSON.stringify(label)} is wider than the ${LABEL_LIMITS.subject} a Subject label may be; shorten it`);
    }
    const keys = new Map<string, Set<string>>();
    const sections = new Map<string, Map<string, number>>();
    /** Paths left undecided, by the Subject whose Section is undecided ('' for an undecided Subject). */
    const undecided = new Map<string, string[]>();
    for (const [p, entry] of Object.entries(panel.controls ?? {})) {
      if (!isRecord(entry)) {
        problems.push(`${id} ${p}: is not an entry (an object with subject, key, section and label; { "replay": true }; or { "drop": "…" })`);
        continue;
      }
      if (!placed(entry)) continue;
      if (entry.subject === UNDECIDED || entry.section === UNDECIDED) {
        const of = entry.subject === UNDECIDED ? '' : entry.subject;
        undecided.set(of, [...(undecided.get(of) ?? []), p]);
      }
      if (entry.subject !== UNDECIDED && !subjectKeys.includes(entry.subject)) problems.push(`${id} ${p}: Subject ${JSON.stringify(entry.subject)} is not one of ${subjectKeys.join(', ')}`);
      if (!entry.key) problems.push(`${id} ${p}: needs an English key`);
      else if (!KEY.test(entry.key)) problems.push(`${id} ${p}: ${JSON.stringify(entry.key)} is not a key (letters, digits and _, starting with a letter)`);
      // The page refuses such a button (src/playbar/names.ts): the plan says so before anything is written.
      const playback = buttons.has(p) ? [entry.key, entry.label].find((name) => name && isPlaybackName(name)) : undefined;
      if (playback) problems.push(`${id} ${p}: the ${playback === entry.key ? 'key' : 'label'} ${JSON.stringify(playback)} names playback, which Dialstudio refuses for a button in the sidebar: make the entry { "replay": true } so the title bar's replay calls it, or give it another ${playback === entry.key ? 'key' : 'label'}`);
      if (entry.subject === UNDECIDED) continue;
      if (entry.key && KEY.test(entry.key)) {
        const inSubject = keys.get(entry.subject) ?? new Set();
        if (inSubject.has(entry.key)) problems.push(`${id} ${p}: ${entry.subject} already has a control ${entry.key}`);
        inSubject.add(entry.key);
        keys.set(entry.subject, inSubject);
      }
      const kind: LabelKind = buttons.has(p) ? 'button' : 'control';
      if (!entry.label) problems.push(`${id} ${p}: needs a label`);
      else if (isOverLimit(kind, estimateLabelWidth(entry.label))) problems.push(`${id} ${p}: the ${kind === 'button' ? 'button label' : 'label'} ${JSON.stringify(entry.label)} is wider than the ${LABEL_LIMITS[kind]} a ${kind === 'button' ? 'button label' : 'label'} may be; shorten it (the explanation goes in "hint")`);
      if (entry.section !== null && entry.section !== UNDECIDED) {
        const bySection = sections.get(entry.subject) ?? new Map();
        bySection.set(entry.section, (bySection.get(entry.section) ?? 0) + 1);
        sections.set(entry.subject, bySection);
        if (isOverLimit('section', estimateLabelWidth(entry.section)) && bySection.get(entry.section) === 1) {
          problems.push(`${id}: the Section label ${JSON.stringify(entry.section)} is wider than the ${LABEL_LIMITS.section} a Section label may be; shorten it`);
        }
      }
    }
    for (const [subject, paths] of undecided) {
      const which = subject ? `Section of ${subject}` : `Subject (${[...subjectKeys, 'or a new one'].join(', ')})`;
      const set = subject ? '"section"' : '"subject" (and "section" where it is "?")';
      problems.push(`${id}: undecided (${JSON.stringify(UNDECIDED)}): which ${which} ${paths.length === 1 ? 'this goes' : `these ${paths.length} go`} in; set ${set} for each in the plan: ${paths.join(', ')}`);
    }
    for (const [subject, bySection] of sections) {
      if (bySection.size > MAX_SECTIONS_PER_SUBJECT) problems.push(`${id}: ${subject} has ${bySection.size} Sections, more than the ${MAX_SECTIONS_PER_SUBJECT} a Subject holds; move some to another Subject`);
      for (const [section, count] of bySection) {
        if (count > MAX_CONTROLS_PER_SECTION) problems.push(`${id}: Section ${JSON.stringify(section)} of ${subject} has ${count} controls, more than the ${MAX_CONTROLS_PER_SECTION} a Section holds; split it`);
      }
    }
  }
  return problems;
}


