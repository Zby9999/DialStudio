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
// Its reason goes into the plan. What it cannot place is marked UNDECIDED ("?") in the plan and listed, and the plan is not written until a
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

/**
 * Units grouped by the signal that tells them apart best: a thing shared by two units or more is a group; a unit
 * whose thing no other unit shares is left over. The code's target is taken whenever it groups anything; otherwise
 * the signal that groups the most units. A signal that puts every unit in one group tells nothing, and one that
 * groups fewer than `share` of the units is not taken. Null when no signal is taken.
 */
function partition<T>(units: T[], signals: Signal<T>[], share = 0): { groups: Group<T>[]; loose: T[] } | null {
  let best: { groups: Group<T>[]; loose: T[] } | null = null;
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

/** `顶灯 亮度` → `顶灯`; `颗粒1` → `颗粒` (the first two characters of a label in Chinese with no space in it). */
function labelHead(label: string): string | null {
  const m = /^(.+?)\s*(?:\s|·|・|:|：|\/|—|-)\s*\S/.exec(label);
  if (m) return m[1].trim();
  const cjk = /^[\p{Script=Han}]{2}/u.exec(label);
  return cjk && label.length > 2 ? cjk[0] : null;
}

/** The first word of a camelCase key after the words all `keys` start with: `topPower` → `top`. */
function keyHeads(keys: string[]): (key: string) => string | null {
  const words = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(' ').map((w) => w.toLowerCase());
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

const fitsSection = (label: string) => !!label && !isOverLimit('section', estimateLabelWidth(label));
const fitsSubject = (label: string) => !!label && !isOverLimit('subject', estimateLabelWidth(label));
const upper = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const list = (items: string[]) => items.join(', ');

/** What a panel's split did: reasons by group (`<subject>` or `<subject>/<Section>`), and lines to check. */
export type Split = { groups: Record<string, string>; notes: string[] };

/**
 * Split `items` (one panel's controls, all in Subject `key`) where a Section or the Subject is over capacity.
 * `subjects` gets the new Subjects; items get their Subject and Section, or UNDECIDED.
 */
export function splitByMeaning(id: string, key: string, subjects: Record<string, string>, items: Item[], hints: Hints): Split {
  const split: Split = { groups: {}, notes: [] };
  const target = (item: Item) => hints.targets?.get(item.path) ?? null;
  const shown = new Map<string, string>();
  for (const t of hints.targets?.values() ?? []) if (!shown.has(t.name)) shown.set(t.name, t.shown);
  /** The Section an undecided control came from, for the Subject's count. */
  const home = new Map<Item, string>();
  const sectionReasons = new Map<string, string>();

  // Sections over capacity.
  const sectionNames = [...new Set(items.map((i) => i.section).filter((s): s is string => s !== null))];
  for (const section of sectionNames) {
    const mine = items.filter((i) => i.section === section);
    if (mine.length <= MAX_CONTROLS_PER_SECTION) continue;
    const head = keyHeads(mine.map((i) => i.key));
    const found = partition(mine, [
      { kind: 'target', of: (i) => target(i)?.name ?? null },
      { kind: 'label', of: (i) => labelHead(i.label) },
      { kind: 'key', of: (i) => head(i.key) },
    ], 0.5);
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
    const taken = new Set(sectionNames.filter((s) => s !== section));
    const name = (wanted: string | null) => {
      if (wanted && fitsSection(wanted) && !taken.has(wanted)) return wanted;
      let n = 2;
      while (taken.has(`${section} ${n}`)) n++;
      return `${section} ${n}`;
    };
    // Blocks no Section may cut: each group (a group over capacity cut in order), and what is left, together. They
    // are packed into as few Sections as hold them, largest first, so the split adds as few Sections to the Subject
    // as it can.
    type Block = { units: Item[]; why: string; label: string | null };
    const blocks: Block[] = [];
    for (const group of found.groups) {
      const why = group.kind === 'target' ? `the code applies to ${shown.get(group.thing) ?? group.thing}`
        : group.kind === 'label' ? `whose labels start with ${group.thing}`
        : `whose keys start with ${group.thing}`;
      const chunks = chunk(group.units, MAX_CONTROLS_PER_SECTION);
      for (const units of chunks) blocks.push({ units, why: `${why}${chunks.length > 1 ? `, cut in order to fit ${MAX_CONTROLS_PER_SECTION}` : ''}`, label: majority(units, (i) => labelHead(i.label)) });
    }
    const made: string[] = [];
    let rest: Block | null = null;
    if (found.loose.length > MAX_CONTROLS_PER_SECTION) {
      undecide(found.loose);
      made.push(`${found.loose.length} undecided ("${UNDECIDED}")`);
    } else if (found.loose.length) {
      rest = { units: found.loose, why: 'that share nothing with the others', label: null };
      blocks.push(rest);
    }
    const bins: Block[][] = [];
    for (const block of [...blocks].sort((a, b) => b.units.length - a.units.length)) {
      const bin = bins.find((b) => b.reduce((n, x) => n + x.units.length, 0) + block.units.length <= MAX_CONTROLS_PER_SECTION);
      if (bin) bin.push(block);
      else bins.push([block]);
    }
    // In the order the controls came; a Section of one group is named by its labels' shared start, the one holding
    // what is left keeps the old name, any other is numbered.
    bins.sort((a, b) => Math.min(...a.flatMap((x) => x.units.map((i) => mine.indexOf(i)))) - Math.min(...b.flatMap((x) => x.units.map((i) => mine.indexOf(i)))));
    const restBin = bins.find((b) => rest && b.includes(rest));
    if (restBin) taken.add(section);
    for (const bin of bins) {
      const sectionName = bin === restBin ? section : name(bin.length === 1 ? bin[0].label : null);
      taken.add(sectionName);
      const units = bin.flatMap((x) => x.units);
      for (const i of units) i.section = sectionName;
      sectionReasons.set(sectionName, `${section} had ${mine.length} controls, more than ${MAX_CONTROLS_PER_SECTION}; ${bin.map((x) => `${x.units.length} controls ${x.why}`).join('; ')}`);
      made.push(`"${sectionName}" (${units.length})`);
    }
    split.notes.push(`${id} ${section}: ${mine.length} controls split by meaning into ${made.join(', ')}; the reasons are under "groups" in the plan`);
  }

  // The Subject over capacity: its Sections (counting undecided controls in the Section they came from).
  const sectionOf = (i: Item) => (i.section === UNDECIDED ? home.get(i)! : i.section);
  const sections = [...new Set(items.map(sectionOf).filter((s): s is string => s !== null))];
  if (sections.length > MAX_SECTIONS_PER_SUBJECT) {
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
    for (const names of byStart.values()) {
      if (new Set(names).size < 2) continue;
      let p = names[0];
      for (const n of names) while (!n.startsWith(p)) p = p.slice(0, -1);
      p = p.replace(/[\s·・:：\-—(（]+$/, '');
      for (const n of names) prefixes.set(n, p);
    }
    const found = partition(sections, [
      { kind: 'target', of: (s) => majority(controlsOf(s), (i) => target(i)?.name ?? null) },
      { kind: 'label', of: (s) => prefixes.get(stem(s)) ?? null },
      { kind: 'key', of: (s) => majority(controlsOf(s), (i) => head(i.key)) },
    ]);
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
      if (loose.length) split.groups[key] = `Sections ${list(loose)}: nothing shared with another Section; they stay in the panel's Subject`;
      made.push(`${key} (${loose.length} Sections)`);
    }
    let n = 2;
    for (const group of groups) {
      // An English thing names the Subject; a Chinese one is named by its controls' shared key, else numbered.
      const english = group.kind === 'label' ? majority(group.units.flatMap(controlsOf), (i) => head(i.key)) : group.thing;
      const why = group.kind === 'target' ? `the code applies their values to ${shown.get(group.thing) ?? group.thing}`
        : group.kind === 'label' ? `their names start with ${group.thing}`
        : `their keys start with ${group.thing}`;
      const chunks = chunk(group.units, MAX_SECTIONS_PER_SUBJECT);
      for (const [c, units] of chunks.entries()) {
        let subject = english ? `${key}${upper(english)}${c ? c + 1 : ''}` : '';
        while (!subject || subject in subjects) subject = `${key}${n++}`;
        const words = english ? `${upper(english.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase())}${c ? ` ${c + 1}` : ''}` : '';
        subjects[subject] = fitsSubject(words) ? words : '';
        for (const s of units) place(s, subject);
        split.groups[subject] = `Sections ${list(units)}: ${why}${chunks.length > 1 ? `; cut in order to fit ${MAX_SECTIONS_PER_SUBJECT}` : ''}`;
        made.push(`${subject} (${units.length} Section${units.length === 1 ? '' : 's'})`);
      }
    }
    if (!looseFits) {
      for (const s of loose) place(s, UNDECIDED);
      made.push(`${loose.length} Sections undecided ("${UNDECIDED}")`);
    }
    split.notes.push(found
      ? `${id}: ${before} Sections, more than the ${MAX_SECTIONS_PER_SUBJECT} a Subject holds, split by meaning into ${made.join(', ')}; the reasons are under "groups" in the plan`
      : `${id}: ${before} Sections, more than the ${MAX_SECTIONS_PER_SUBJECT} a Subject holds, and nothing in their names, keys or code tells which go together: their Subject is undecided ("${UNDECIDED}") in the plan`);
  }

  for (const [section, reason] of sectionReasons) {
    const subject = items.find((i) => i.section === section)?.subject;
    if (subject) split.groups[`${subject}/${section}`] = reason;
  }
  return split;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
