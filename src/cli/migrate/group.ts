// Splitting a panel that is over capacity by meaning (issue #98). A Subject is one thing you can point at on screen
// and a Section one direction of adjustment, so a Section over MAX_CONTROLS_PER_SECTION or a Subject over
// MAX_SECTIONS_PER_SUBJECT is cut where the controls stop being about the same thing, never by their order. What
// tells things apart, strongest first:
//
//   1. the element the code applies the values to (`<Robot x={v.x}>`, `ball.style.left = …`; source.ts appliedTo);
//   2. for a Section: the start its controls' labels share (`顶灯 亮度`, `顶灯 角度`);
//      for a Subject: the start its Sections' names share (`真手位置`, `真手光照`);
//   3. the first word its English keys share (`techX`, `techY`).
//
// The code's target is used whenever it groups anything; otherwise whichever of the others groups the most (in a
// Section, it has to account for at least half the controls: two labels starting alike among fourteen say little).
// What is left over and still too much is tried with the signals not yet used. The reasons go into the plan. What it cannot place is marked UNDECIDED ("?") in the plan and listed, and the plan is not written until a
// person or an agent decides it.
import { MAX_CONTROLS_PER_SECTION, MAX_SECTIONS_PER_SUBJECT } from '../../capacity';
import { estimateLabelWidth, isOverLimit } from '../../label-limits';
import type { Target } from './source';

/** The mark of a Subject or Section left for a person or an agent to decide. */
export const UNDECIDED = '?';

/** One control placed in a Subject, as plan.ts proposes it. */
export type Item = { path: string; subject: string; key: string; section: string | null; label: string };

/** What the code tells about each control, by DialKit path. */
export type Hints = { targets?: Map<string, Target> };

type Signal<T> = { kind: 'target' | 'label' | 'key'; of: (unit: T) => string | null };
type Group<T> = { thing: string; kind: Signal<T>['kind']; units: T[] };

type Found<T> = { groups: Group<T>[]; loose: T[] };

/**
 * Units grouped by the signal that tells them apart best: a thing shared by two units or more is a group; a unit
 * whose thing no other unit shares is left over. The code's target is taken whenever it groups anything; otherwise
 * the signal that groups the most units. A signal that puts every unit in one group tells nothing, and one that
 * groups fewer than `share` of the units is not taken. While more than `room` are left over, the signals not yet
 * taken are tried on them. Null when no signal is taken.
 */
function partition<T>(units: T[], signals: Signal<T>[], room: number, share = 0): Found<T> | null {
  const first = pick(units, signals, share);
  if (!first) return null;
  const found = { groups: [...first.groups], loose: first.loose };
  let rest = signals.filter((s) => s.kind !== first.groups[0].kind);
  while (found.loose.length > room && rest.length) {
    const next = pick(found.loose, rest, 0);
    if (!next) break;
    found.groups.push(...next.groups);
    found.loose = next.loose;
    rest = rest.filter((s) => s.kind !== next.groups[0].kind);
  }
  return found;
}

function pick<T>(units: T[], signals: Signal<T>[], share: number): Found<T> | null {
  let best: Found<T> | null = null;
  for (const signal of signals) {
    const by = new Map<string, T[]>();
    for (const unit of units) {
      const thing = signal.of(unit);
      if (thing) by.set(thing, [...(by.get(thing) ?? []), unit]);
    }
    const groups = [...by].filter(([, us]) => us.length > 1).map(([thing, us]) => ({ thing, kind: signal.kind, units: us }));
    if (!groups.length || (groups.length === 1 && groups[0].units.length === units.length)) continue;
    const grouped = new Set(groups.flatMap((g) => g.units));
    if (grouped.size < units.length * share) continue;
    const found = { groups, loose: units.filter((u) => !grouped.has(u)) };
    if (signal.kind === 'target') return found;
    if (!best || found.loose.length < best.loose.length) best = found;
  }
  return best;
}

/** What separates a name's head from the rest: `顶灯 · 亮度`, `Key: intensity`. */
const SEPARATORS = '·|・|:|：|\\/|—|-';

/** `顶灯 亮度` → `顶灯`; `颗粒1` → `颗粒` (the first two characters of a label in Chinese with no space in it). */
function labelHead(label: string): string | null {
  const m = new RegExp(`^(.+?)\\s*(?:\\s|${SEPARATORS})\\s*\\S`).exec(label);
  if (m) return m[1].trim();
  const cjk = /^[\p{Script=Han}]{2}/u.exec(label);
  return cjk && label.length > 2 ? cjk[0] : null;
}

/** The first word of a camelCase key after the words all `keys` start with: `topPower` → `top`. */
function keyHeads(keys: string[]): (key: string) => string | null {
  const words = (key: string) => spaced(key).split(' ');
  const all = keys.filter(Boolean).map(words);
  let shared = 0;
  while (all.length > 1 && all.every((w) => w.length > shared + 1 && w[shared] === all[0][shared])) shared++;
  return (key: string) => {
    if (!key) return null;
    const w = words(key);
    return w.length > shared ? w[shared].replace(/\d+$/, '') || null : null;
  };
}

/** The most common value of `of` among `items` when more than half of them have it. */
function majority<T>(items: T[], of: (item: T) => string | null): string | null {
  const counts = new Map<string, number>();
  for (const item of items) {
    const v = of(item);
    if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const [best] = [...counts].sort((a, b) => b[1] - a[1]);
  return best && best[1] * 2 > items.length ? best[0] : null;
}

const fits = (kind: 'section' | 'subject', label: string) => !!label && !isOverLimit(kind, estimateLabelWidth(label));
/** `techHand` → `tech hand`. */
const spaced = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();

/** Why a group goes together, after "the ones": `whose labels start with 顶灯`, `the code applies to <Lights>`. */
function because(group: Group<unknown>, shown: Map<string, string>, of: 'controls' | 'Sections'): string {
  const thing = group.kind === 'target' ? shown.get(group.thing) ?? group.thing : group.thing;
  if (group.kind === 'target') return of === 'controls' ? `the code applies to ${thing}` : `whose values the code applies to ${thing}`;
  return `whose ${group.kind === 'key' ? 'keys' : of === 'controls' ? 'labels' : 'names'} start with ${thing}`;
}
const upper = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const list = (items: string[]) => items.join(', ');

/** What a panel's split did: the reason for each new Subject or Section (`<subject>` or `<subject>/<Section>`), and lines to check. */
export type Split = { reasons: Record<string, string>; notes: string[] };

/**
 * Split `items` (one panel's controls, all in Subject `key`) where a Section or the Subject is over capacity.
 * `subjects` gets the new Subjects, none of them a key in `taken` (other panels'); items get their Subject and
 * Section, or UNDECIDED.
 */
export function splitByMeaning(id: string, key: string, subjects: Record<string, string>, items: Item[], hints: Hints, taken: Set<string>): Split {
  const split: Split = { reasons: {}, notes: [] };
  const target = (item: Item) => hints.targets?.get(item.path) ?? null;
  const shown = new Map<string, string>();
  for (const t of hints.targets?.values() ?? []) if (!shown.has(t.name)) shown.set(t.name, t.shown);
  /** The Section an undecided control came from, for the Subject's count. */
  const home = new Map<Item, string>();
  const sectionReasons = new Map<string, string>();

  // Sections over capacity.
  const sectionNames = [...new Set(items.map((i) => i.section).filter((s): s is string => s !== null))];
  /** Every Section label in the Subject, the ones splits make included. */
  const named = new Set(sectionNames);
  for (const section of sectionNames) {
    const mine = items.filter((i) => i.section === section);
    if (mine.length <= MAX_CONTROLS_PER_SECTION) continue;
    const head = keyHeads(mine.map((i) => i.key));
    const found = partition(mine, [
      { kind: 'target', of: (i) => target(i)?.name ?? null },
      { kind: 'label', of: (i) => labelHead(i.label) },
      { kind: 'key', of: (i) => head(i.key) },
    ], MAX_CONTROLS_PER_SECTION, 0.5);
    const undecide = (what: Item[]) => {
      for (const i of what) {
        home.set(i, section);
        i.section = UNDECIDED;
      }
    };
    if (!found) {
      undecide(mine);
      split.notes.push(`${id} ${section}: ${mine.length} controls, more than the ${MAX_CONTROLS_PER_SECTION} a Section holds, and nothing in their labels, keys or code tells them apart: they are undecided ("${UNDECIDED}") in the plan`);
      continue;
    }
    named.delete(section);
    const name = (wanted: string | null) => {
      if (wanted && fits('section', wanted) && !named.has(wanted)) return wanted;
      let n = 2;
      while (named.has(`${section} ${n}`)) n++;
      return `${section} ${n}`;
    };
    // One Section for each group, named by its labels' shared start when they have one; what is left keeps the old
    // name. A group still over capacity is one thing with more controls than a Section holds: undecided, not cut.
    const made: string[] = [];
    const left = found.loose.length <= MAX_CONTROLS_PER_SECTION ? found.loose : [];
    if (left.length) named.add(section);
    const over = [...found.groups.filter((g) => g.units.length > MAX_CONTROLS_PER_SECTION).flatMap((g) => g.units), ...(left.length ? [] : found.loose)];
    for (const group of found.groups) {
      if (group.units.length > MAX_CONTROLS_PER_SECTION) continue;
      const sectionName = name(majority(group.units, (i) => labelHead(i.label)));
      named.add(sectionName);
      for (const i of group.units) i.section = sectionName;
      sectionReasons.set(sectionName, `${section} had ${mine.length} controls, more than ${MAX_CONTROLS_PER_SECTION}; these ${group.units.length} are the ones ${because(group, shown, 'controls')}`);
      made.push(`"${sectionName}" (${group.units.length})`);
    }
    if (left.length) {
      sectionReasons.set(section, `${section} had ${mine.length} controls, more than ${MAX_CONTROLS_PER_SECTION}; these ${left.length} share nothing with the others and stay`);
      made.push(`"${section}" (${left.length}, what is left)`);
    }
    if (over.length) {
      undecide(over);
      made.push(`${over.length} undecided ("${UNDECIDED}")`);
    }
    split.notes.push(`${id} ${section}: ${mine.length} controls split by meaning into ${made.join(', ')}; the reasons are under "reasons" in the plan`);
  }

  // The Subject over capacity: its Sections (counting undecided controls in the Section they came from).
  const sectionOf = (i: Item) => (i.section === UNDECIDED ? home.get(i)! : i.section);
  const sections = [...new Set(items.map(sectionOf).filter((s): s is string => s !== null))];
  // A panel with no Subject key yet is left whole: its key is decided first (checkPlan reports both).
  if (sections.length > MAX_SECTIONS_PER_SUBJECT && key) {
    const controlsOf = (section: string) => items.filter((i) => sectionOf(i) === section);
    const head = keyHeads(items.map((i) => i.key));
    const stem = (section: string) => section.replace(/\s+\d+$/, '');
    // Section names grouped by their first two characters, a group named by what all its names start with.
    const prefixes = new Map<string, string>();
    const byStart = new Map<string, string[]>();
    for (const s of sections) {
      const start = [...stem(s).replace(/\s/g, '')].slice(0, 2).join('');
      if ([...start].length === 2) byStart.set(start, [...(byStart.get(start) ?? []), stem(s)]);
    }
    // Two names alike count too: `光` and `光 2`, the halves of a Section split before, stay together.
    for (const names of byStart.values()) {
      if (names.length < 2) continue;
      let p = [...names[0]];
      for (const n of names) while (!n.startsWith(p.join(''))) p.pop();
      const prefix = p.join('').replace(new RegExp(`(\\s|${SEPARATORS}|\\(|（)+$`), '');
      if (!prefix) continue;
      for (const n of names) prefixes.set(n, prefix);
    }
    const found = partition(sections, [
      { kind: 'target', of: (s) => majority(controlsOf(s), (i) => target(i)?.name ?? null) },
      { kind: 'label', of: (s) => prefixes.get(stem(s)) ?? null },
      { kind: 'key', of: (s) => majority(controlsOf(s), (i) => head(i.key)) },
    ], MAX_SECTIONS_PER_SUBJECT);
    const before = sections.length;
    const subjectLabel = subjects[key];
    delete subjects[key];
    const made: string[] = [];
    const place = (section: string, subject: string) => {
      for (const i of controlsOf(section)) i.subject = subject;
    };
    const loose = found ? found.loose : sections;
    const groups = found?.groups ?? [];
    // What shares nothing stays in the panel's Subject, when it fits.
    const looseFits = loose.length <= MAX_SECTIONS_PER_SUBJECT;
    // The panel's Subject stays for what is left in it, and as a choice for what is undecided.
    if (!looseFits || loose.length || items.some((i) => i.section === null)) subjects[key] = subjectLabel;
    if (looseFits && (loose.length || items.some((i) => i.section === null))) {
      if (loose.length) split.reasons[key] = `Sections ${list(loose)}: they share nothing with another Section and stay in the panel's Subject`;
      made.push(`${key} (${loose.length} Sections)`);
    }
    let n = 2;
    for (const group of groups) {
      // An English thing names the Subject; a Chinese one is named by its controls' shared key, else numbered.
      const english = group.kind === 'label' ? majority(group.units.flatMap(controlsOf), (i) => head(i.key)) : group.thing;
      const why = because(group, shown, 'Sections');
      // One thing with more Sections than a Subject holds is not cut in order: it is left to decide.
      if (group.units.length > MAX_SECTIONS_PER_SUBJECT) {
        for (const s of group.units) place(s, UNDECIDED);
        made.push(`${group.units.length} Sections ${why}, more than a Subject holds, undecided ("${UNDECIDED}")`);
        continue;
      }
      let subject = english ? `${key}${upper(english)}` : '';
      while (!subject || subject in subjects || taken.has(subject)) subject = `${key}${n++}`;
      const words = english ? upper(spaced(english)) : '';
      subjects[subject] = fits('subject', words) ? words : '';
      for (const s of group.units) place(s, subject);
      split.reasons[subject] = `Sections ${list(group.units)}: the ones ${why}`;
      made.push(`${subject} (${group.units.length} Section${group.units.length === 1 ? '' : 's'})`);
    }
    if (!looseFits) {
      for (const s of loose) place(s, UNDECIDED);
      made.push(`${loose.length} Sections undecided ("${UNDECIDED}")`);
    }
    split.notes.push(found
      ? `${id}: ${before} Sections, more than the ${MAX_SECTIONS_PER_SUBJECT} a Subject holds, split by meaning into ${made.join(', ')}; the reasons are under "reasons" in the plan`
      : `${id}: ${before} Sections, more than the ${MAX_SECTIONS_PER_SUBJECT} a Subject holds, and nothing in their names, keys or code tells which go together: their Subject is undecided ("${UNDECIDED}") in the plan`);
  }

  for (const [section, reason] of sectionReasons) {
    const subject = items.find((i) => i.section === section)?.subject;
    if (subject && subject !== UNDECIDED) split.reasons[`${subject}/${section}`] = reason;
  }
  return split;
}
