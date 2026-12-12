// Organizing a Subject (Ticket #10): `dialstudio move|label|hint|section`. Each changes only `structure` in the
// Subject's file (docs/adr/0003), never the source, so nothing is hot-updated: a running page's dev server pushes the
// file and the sidebar follows at once, as for `set`. Copying a Subject declares a new key, so it is in add.ts.
//
//   dialstudio move hero.tint gap --section 外观 [--before|--after <control>]   (or --no-section)
//   dialstudio label hero.size 字号          dialstudio hint hero.size 主标题的字号   (no text: remove it)
//   dialstudio section hero 布局 [--rename 排版] [--before|--after <Section>] [--collapsed|--expanded]
//
// A Section is made by putting a control in it (move, or add --section) and goes away with its last control. Every
// change is checked against the capacity limits (src/cli/rules.ts) on the Sections as the sidebar will show them.
import { arrange, type SectionData } from '../store/structure';
import { checkCapacity, checkLabel } from './rules';
import { labelKindOf } from '../label-limits';
import { CommandError, checkUnchanged, findSubject, isRecord, resolveControl, writeFiles, type Control, type Json, type Subject } from './subjects';

export const ORGANIZE_COMMANDS = ['move', 'label', 'hint', 'section'] as const;
export type OrganizeCommand = (typeof ORGANIZE_COMMANDS)[number];

export const ORGANIZE_USAGE = `  dialstudio move <subject.control> [<control>...] (--section <Section> | --no-section) [--before|--after <control>]
                                                    put controls in a Section (a new label makes one), in order
                                                    later keys can omit the Subject (hero.tint gap)
                                                    without --section, --before/--after reorders within a Section
  dialstudio label <subject.control> <label>        change what the sidebar calls a control
  dialstudio hint <subject.control> [<hint>]        set the hint shown on hover; no text removes it
  dialstudio section <subject> <Section> [--rename <label>] [--before|--after <Section>] [--collapsed|--expanded]
                                                    rename or reorder a Section, or have it start collapsed
                                                    (--expanded: start open again, the default)`;

export function organize(command: OrganizeCommand, subjects: Subject[], args: string[], json: boolean): string {
  switch (command) {
    case 'move':
      return move(subjects, args, json);
    case 'label':
      return label(subjects, args, json);
    case 'hint':
      return hint(subjects, args, json);
    case 'section':
      return section(subjects, args, json);
  }
}

type Flags = { positional: string[]; values: Record<string, string>; flags: Set<string> };

/** `--name value` / `--name=value` for the names in `valued`, bare `--name` for those in `bare`; anything else is refused. */
function parseFlags(args: string[], valued: string[], bare: string[], usage: string): Flags {
  const result: Flags = { positional: [], values: {}, flags: new Set() };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const eq = arg.indexOf('=');
    const name = eq > 0 && arg.startsWith('--') ? arg.slice(0, eq) : arg;
    if (valued.includes(name)) {
      const value = eq > 0 ? arg.slice(eq + 1) : args[++i];
      if (value === undefined) throw new CommandError(`${name} needs a value`, 2);
      result.values[name] = value;
    } else if (bare.includes(arg)) result.flags.add(arg);
    else if (/^--[a-z]/.test(arg)) throw new CommandError(`unknown option ${arg}; usage: ${usage}`, 2);
    else result.positional.push(arg);
  }
  return result;
}

// ---------- the structure, as stored ----------

type RawSection = Record<string, Json> & { label: Json; controls: Json[] };

/** A copy of the Subject's file and its `structure`, with `sections` a list and `controls` an object, or a refusal. */
function editable(subject: Subject) {
  const file = structuredClone(subject.file) as Record<string, Json>;
  const where = `dialstudio/works/default/${subject.key}.json`;
  const structure = file.structure ?? {};
  if (!isRecord(structure)) throw new CommandError(`"structure" in ${where} is not an object; fix it first`);
  const sections = structure.sections ?? [];
  if (!Array.isArray(sections)) throw new CommandError(`"structure.sections" in ${where} is not a list; fix it first`);
  for (const entry of sections) {
    if (isRecord(entry) && entry.controls !== undefined && !Array.isArray(entry.controls)) {
      throw new CommandError(`Section ${JSON.stringify(entry.label)} in ${where} has no list of controls; fix it first`);
    }
    if (isRecord(entry) && entry.controls === undefined) entry.controls = [];
  }
  const controls = structure.controls ?? {};
  if (!isRecord(controls)) throw new CommandError(`"structure.controls" in ${where} is not an object; fix it first`);
  // `sections` first, then `controls`, as add writes them.
  delete structure.sections;
  delete structure.controls;
  file.structure = { sections, controls, ...structure };
  return { file, structure: file.structure as Record<string, Json>, sections: sections as RawSection[], controls };
}

/** The Sections as the sidebar would show them with `structure`. */
function shown(subject: Subject, structure: Json): SectionData[] {
  return arrange(subject.keys, structure).sections;
}

/** Write the Subject's file, unless a running page wrote it since it was read: then nothing is written. */
function save(subject: Subject, file: Record<string, Json>, what: string): void {
  checkUnchanged(subject, what);
  writeFiles([{ file: subject.filePath, text: JSON.stringify(file, null, 2) + '\n' }]);
  subject.file = file as Subject['file'];
}

/** A pair's values are placed with it (src/pair.ts): moving one, or placing beside one, means the pair. */
function refuseValueOfPair(control: Control): void {
  if (control.pair === null) return;
  const pair = control.path.slice(0, -control.key.length) + control.pair;
  throw new CommandError(`${control.path} is a value of the pair ${pair}; move the pair: dialstudio move ${pair} …`);
}

// ---------- move ----------

const MOVE_USAGE = 'dialstudio move <subject.control>... (--section <Section> | --no-section) [--before|--after <control>]';

function move(subjects: Subject[], args: string[], json: boolean): string {
  const { positional, values, flags } = parseFlags(args, ['--section', '--before', '--after'], ['--no-section'], MOVE_USAGE);
  if (!positional.length) throw new CommandError(`usage: ${MOVE_USAGE}`, 2);
  const first = resolveControl(subjects, positional[0]);
  const { subject } = first;
  const resolve = (name: string) => resolveControl(subjects, name.includes('.') ? name : `${subject.key}.${name}`);
  const picked = [first, ...positional.slice(1).map(resolve)];
  for (const { control } of picked) refuseValueOfPair(control);
  if (picked.some((entry) => entry.subject !== subject)) throw new CommandError(`move controls of one Subject at a time (${positional.join(', ')})`, 2);
  const moved = [...new Set(picked.map((entry) => entry.control.key))];
  const names = moved.map((key) => `${subject.key}.${key}`).join(', ');

  const noSection = flags.has('--no-section');
  if (values['--before'] !== undefined && values['--after'] !== undefined) throw new CommandError('give --before or --after, not both', 2);
  const anchorName = values['--before'] ?? values['--after'];
  const after = values['--after'] !== undefined;
  if (noSection && values['--section'] !== undefined) throw new CommandError('give --section or --no-section, not both', 2);
  if (noSection && anchorName !== undefined) throw new CommandError('controls in no Section keep the order the code declares them in; --no-section takes no --before or --after', 2);
  if (!noSection && values['--section'] === undefined && anchorName === undefined) {
    throw new CommandError(`say where ${names} goes: --section <Section>, --no-section, or --before/--after <control>`, 2);
  }
  const beside = anchorName === undefined ? null : resolve(anchorName);
  if (beside && beside.subject !== subject) throw new CommandError(`${anchorName} is in ${beside.subject.key}, not ${subject.key}`);
  const anchor = beside?.control;
  if (anchor) refuseValueOfPair(anchor);
  if (anchor && moved.includes(anchor.key)) {
    throw new CommandError(moved.length === 1 ? `${anchor.path} can't go ${after ? 'after' : 'before'} itself` : `${anchor.path} is one of the controls being moved`, 2);
  }
  let target: string | null = null;
  if (values['--section'] !== undefined) target = checkLabel('section', values['--section'], names);
  else if (anchor) {
    if (anchor.section === null) throw new CommandError(`${anchor.path} is in no Section, where controls keep the order the code declares them in; put ${names} in a Section to order it`);
    target = anchor.section;
  }
  if (anchor && anchor.section !== target) {
    throw new CommandError(`${anchor.path} is ${anchor.section === null ? 'in no Section' : `in section ${JSON.stringify(anchor.section)}`}, not ${JSON.stringify(target)}`);
  }

  const { file, structure, sections } = editable(subject);
  const kept: RawSection[] = [];
  for (const entry of sections) {
    if (!isRecord(entry)) {
      kept.push(entry);
      continue;
    }
    const before = entry.controls.length;
    entry.controls = entry.controls.filter((key) => !(typeof key === 'string' && moved.includes(key)));
    // The last control out of a Section takes the Section with it.
    if (!(before && !entry.controls.length)) kept.push(entry);
  }
  let created = false;
  if (target !== null) {
    const named = kept.filter((candidate) => isRecord(candidate) && candidate.label === target);
    // A hand-edited file may repeat a label: the entry holding the anchor, else the first, which is the one shown.
    let entry = named.find((candidate) => anchor && candidate.controls.includes(anchor.key)) ?? named[0];
    if (!entry) {
      entry = { label: target, controls: [] };
      kept.push(entry);
      created = true;
    }
    const at = anchor ? entry.controls.indexOf(anchor.key) + (after ? 1 : 0) : entry.controls.length;
    entry.controls.splice(at, 0, ...moved);
  }
  structure.sections = kept;
  const result = shown(subject, structure);
  checkCapacity(subject.key, subject.sections, result, names, moved.length);
  save(subject, file, `moving ${names}`);

  if (json) return JSON.stringify({ subject: subject.key, moved, section: target, sections: result }) + '\n';
  if (target === null) return `moved ${names} out of ${moved.length === 1 ? 'its section' : 'their sections'}\n`;
  const place = anchor ? `, ${after ? 'after' : 'before'} ${anchor.path}` : '';
  return `moved ${names} into section ${JSON.stringify(target)}${created ? ' (new)' : ''}${place}\n`;
}

// ---------- label, hint ----------

function label(subjects: Subject[], args: string[], json: boolean): string {
  const usage = 'dialstudio label <subject.control> <label>';
  const { positional } = parseFlags(args, [], [], usage);
  if (positional.length === 2 && !positional[0].includes('.')) {
    const subject = findSubject(subjects, positional[0]);
    // Held to a Subject label's rules first, so the label to write in the source is one the page accepts.
    const text = checkLabel('subject', positional[1], subject.key);
    throw new CommandError(`a Subject's label is declared in the source with its key (useDialKit(${JSON.stringify(text)}, …, { id: ${JSON.stringify(subject.key)} })); change it there`);
  }
  if (positional.length !== 2) throw new CommandError(`usage: ${usage}`, 2);
  const { subject, control } = resolveControl(subjects, positional[0]);
  // One value of a pair shows its name in a short track: the limit of a value's name.
  const text = checkLabel(control.pair === null ? labelKindOf(control.type) : 'valueName', positional[1], control.path, (said) => `dialstudio hint ${control.path} ${JSON.stringify(said)}`);
  setWords(subject, control, { label: text }, `relabelling ${control.path}`);
  if (json) return JSON.stringify({ path: control.path, label: text, from: control.label }) + '\n';
  return `${control.path} ${control.label === null ? '(no label)' : JSON.stringify(control.label)} → ${JSON.stringify(text)}\n`;
}

function hint(subjects: Subject[], args: string[], json: boolean): string {
  const usage = 'dialstudio hint <subject.control> [<hint>]';
  const { positional } = parseFlags(args, [], [], usage);
  if (positional.length < 1 || positional.length > 2) throw new CommandError(`usage: ${usage} (quote a hint with spaces)`, 2);
  const { subject, control } = resolveControl(subjects, positional[0]);
  const text = positional[1]?.trim() || null;
  if (text !== null && /[\r\n]/.test(text)) throw new CommandError(`${control.path}: the hint is on more than one line`);
  setWords(subject, control, { hint: text }, `changing the hint of ${control.path}`);
  if (json) return JSON.stringify({ path: control.path, hint: text, from: control.hint }) + '\n';
  return text === null ? `${control.path} hint removed\n` : `${control.path} hint ${JSON.stringify(text)}\n`;
}

/** Set (a string) or remove (null) a control's label or hint in `structure.controls`. */
function setWords(subject: Subject, control: Control, change: { label?: string; hint?: string | null }, what: string): void {
  const { file, controls } = editable(subject);
  const entry = isRecord(controls[control.key]) ? controls[control.key] as Record<string, Json> : {};
  for (const [field, value] of Object.entries(change)) {
    if (value === null) delete entry[field];
    else entry[field] = value!;
  }
  // `label` before `hint`, as add writes them.
  const ordered: Record<string, Json> = {};
  for (const field of ['label', 'hint']) if (entry[field] !== undefined) ordered[field] = entry[field];
  if (Object.keys(entry).length) controls[control.key] = { ...ordered, ...entry };
  else delete controls[control.key];
  save(subject, file, what);
}

// ---------- section ----------

const SECTION_USAGE = 'dialstudio section <subject> <Section> [--rename <label>] [--before|--after <Section>] [--collapsed|--expanded]';

function section(subjects: Subject[], args: string[], json: boolean): string {
  const { positional, values, flags } = parseFlags(args, ['--rename', '--before', '--after'], ['--collapsed', '--expanded'], SECTION_USAGE);
  if (positional.length !== 2) throw new CommandError(`usage: ${SECTION_USAGE}`, 2);
  const subject = findSubject(subjects, positional[0]);
  const name = positional[1];
  if (values['--before'] !== undefined && values['--after'] !== undefined) throw new CommandError('give --before or --after, not both', 2);
  if (flags.has('--collapsed') && flags.has('--expanded')) throw new CommandError('give --collapsed or --expanded, not both', 2);
  const other = values['--before'] ?? values['--after'];
  const after = values['--after'] !== undefined;
  const collapse = flags.has('--collapsed') ? true : flags.has('--expanded') ? false : null;
  if (values['--rename'] === undefined && other === undefined && collapse === null) {
    throw new CommandError('say what to change: --rename <label>, --before/--after <Section>, --collapsed or --expanded', 2);
  }
  if (other === name) throw new CommandError(`section ${JSON.stringify(name)} can't go ${after ? 'after' : 'before'} itself`, 2);

  const { file, structure, sections } = editable(subject);
  const find = (label: string) => {
    const entry = sections.find((candidate) => isRecord(candidate) && candidate.label === label);
    if (entry && subject.sections.some((candidate) => candidate.label === label)) return entry;
    const known = subject.sections.map((candidate) => candidate.label);
    throw new CommandError(`${subject.key} has no section ${JSON.stringify(label)}${known.length ? ` (sections: ${known.join(', ')})` : ' (it has none yet: dialstudio move <controls> --section <Section> makes one)'}`);
  };
  const entry = find(name);
  const said: string[] = [];
  let renamed: string | null = null;
  if (values['--rename'] !== undefined) {
    renamed = checkLabel('section', values['--rename'], `${subject.key} section ${JSON.stringify(name)}`);
    if (renamed !== name && sections.some((candidate) => isRecord(candidate) && candidate.label === renamed)) throw new CommandError(`${subject.key} already has a section ${JSON.stringify(renamed)}`);
    entry.label = renamed;
  }
  if (other !== undefined) {
    const anchor = find(other);
    sections.splice(sections.indexOf(entry), 1);
    sections.splice(sections.indexOf(anchor) + (after ? 1 : 0), 0, entry);
    said.push(`moved ${after ? 'after' : 'before'} ${JSON.stringify(other)}`);
  }
  if (collapse === true) entry.collapsed = true;
  if (collapse === false) delete entry.collapsed;
  if (collapse !== null) said.push(collapse ? 'starts collapsed' : 'starts open');
  const result = shown(subject, structure);
  checkCapacity(subject.key, subject.sections, result, `${subject.key} section ${JSON.stringify(name)}`, 0);
  save(subject, file, `changing section ${JSON.stringify(name)} of ${subject.key}`);

  if (json) return JSON.stringify({ subject: subject.key, section: renamed ?? name, from: name, sections: result }) + '\n';
  const head = `${subject.key} section ${JSON.stringify(name)}`;
  return renamed !== null
    ? `${head} → ${JSON.stringify(renamed)}${said.length ? `, ${said.join(', ')}` : ''}\n`
    : `${head} ${said.join(', ')}\n`;
}
