// How a Subject is organized, as data (docs/adr/0003): which Section each control is in, in what order, and the
// labels and hints people see. It sits in the Subject's file next to the current values, under `structure`:
//
//   "structure": {
//     "sections": [{ "label": "布局", "controls": ["gap", "origin"] }, { "label": "动效", "controls": ["enter"], "collapsed": true }],
//     "controls": { "size": { "label": "大小", "hint": "主标题的字号" }, "gap": { "label": "间距" } },
//     "archived": true
//   }
//
// `archived` (Ticket #13): the Subject's values apply as always, but the workbench's sidebar leaves it out until it is
// restored. Absent means not archived.
//
// The code declares only keys, types, ranges and defaults; nothing here changes how a value is reached
// (`hero.gap` stays `hero.gap` whichever Section it is in). Sections are one level: a Section holds control keys,
// never another Section. Controls in no Section come first, in the order the code declares them; then each
// Section in order, its controls in the order listed. A key the code does not declare is skipped.
//
// The page and the command line both read it through this module, so they agree on where a control is.
// Nothing here imports from the page or Node.

/** One control's label and hint, by control key. */
export type ControlWords = { label?: string; hint?: string };

/** A Section: a label and the keys of its controls, in order; `collapsed` when the sidebar starts with it closed. */
export type SectionData = { label: string; controls: string[]; collapsed?: true };

/** `structure` in a Subject file, as written by people and commands. */
export type SubjectStructure = {
  sections?: SectionData[];
  controls?: Record<string, ControlWords>;
  archived?: true;
};

/** Whether the structure marks its Subject archived (Ticket #13). Only `true` counts; anything else is not archived. */
export function isArchived(structure: unknown): boolean {
  return isRecord(structure) && structure.archived === true;
}

/**
 * A copy of `structure` (an object, or undefined for none) marked archived or not, every other field as it was.
 * Undefined when nothing is left, so a structure that held only the mark goes back to none.
 */
export function withArchived<T>(structure: Record<string, T> | undefined, archived: boolean): Record<string, T | true> | undefined {
  const next: Record<string, T | true> = { ...structure };
  if (archived) next.archived = true;
  else delete next.archived;
  return Object.keys(next).length ? next : undefined;
}

/** What the structure says about the controls the code declares, cleaned up, with what was wrong in it. */
export type Arrangement = {
  /** Keys in no Section, in declaration order. */
  loose: string[];
  /** Sections with at least one declared control, in order. */
  sections: SectionData[];
  /** Label and hint by key, for keys that have one. */
  words: Map<string, ControlWords>;
  /** Mistakes in the structure, one sentence each (a key in two Sections, a Section with no label...). */
  problems: string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const nonEmpty = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined);

/**
 * Place the declared keys by the structure. `named` are keys that have a label and hint but no place of their own:
 * the two values of a paired control (src/pair.ts), which go wherever their pair goes. Anything unusable in it (not an object, a Section without a label, a
 * Section listed inside a Section) is reported and skipped, never thrown: a hand-edited file must not take the
 * page down.
 */
export function arrange(declared: readonly string[], structure: unknown, named: readonly string[] = []): Arrangement {
  const known = new Set(declared);
  const nameable = new Set([...declared, ...named]);
  const words = new Map<string, ControlWords>();
  const problems: string[] = [];
  const sections: SectionData[] = [];
  const placed = new Set<string>();

  if (structure !== undefined && structure !== null && !isRecord(structure)) {
    problems.push('"structure" is not an object, so it was ignored');
  }
  const data = isRecord(structure) ? structure : {};

  if (isRecord(data.controls)) {
    for (const [key, entry] of Object.entries(data.controls)) {
      if (!nameable.has(key) || !isRecord(entry)) continue;
      const label = nonEmpty(entry.label);
      const hint = nonEmpty(entry.hint);
      if (label || hint) words.set(key, { ...(label ? { label } : {}), ...(hint ? { hint } : {}) });
    }
  } else if (data.controls !== undefined) {
    problems.push('"structure.controls" is not an object, so no label or hint was read');
  }

  if (Array.isArray(data.sections)) {
    const labels = new Set<string>();
    data.sections.forEach((entry, index) => {
      const label = isRecord(entry) ? nonEmpty(entry.label) : undefined;
      if (!isRecord(entry) || !label) {
        problems.push(`Section ${index + 1} has no label, so it was skipped`);
        return;
      }
      if (labels.has(label)) problems.push(`two Sections are called "${label}"`);
      labels.add(label);
      const keys: string[] = [];
      for (const item of Array.isArray(entry.controls) ? entry.controls : []) {
        if (typeof item !== 'string') {
          problems.push(`Section "${label}" lists something that is not a control key; Sections hold controls only, one level`);
          continue;
        }
        if (!known.has(item)) continue;
        if (placed.has(item)) {
          problems.push(`"${item}" is in more than one Section; it stays in the first`);
          continue;
        }
        placed.add(item);
        keys.push(item);
      }
      if (entry.controls !== undefined && !Array.isArray(entry.controls)) problems.push(`Section "${label}" has no list of controls`);
      if (keys.length) sections.push(entry.collapsed === true ? { label, controls: keys, collapsed: true } : { label, controls: keys });
    });
  } else if (data.sections !== undefined) {
    problems.push('"structure.sections" is not a list, so every control is shown without a Section');
  }

  return { loose: declared.filter((key) => !placed.has(key)), sections, words, problems };
}

/** Section label by control key, for keys in a Section. */
export function sectionByKey(arrangement: Arrangement): Map<string, string> {
  const map = new Map<string, string>();
  for (const section of arrangement.sections) for (const key of section.controls) map.set(key, section.label);
  return map;
}
