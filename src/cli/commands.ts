// `mallestudio list|get|set`: read and change current values (Ticket #7); `mallestudio add` (src/cli/add.ts, Ticket #9);
// `mallestudio save` (src/cli/save.ts, Ticket #15) makes current values the code's defaults. Output is short, one line per
// control, so an agent reads a whole answer in one go; `--json` gives the same structured.
//
// `set` writes the Subject's file. When the page is running, its dev server sees the file change and pushes
// it to the page, which shows the new value without a reload or a hot update and highlights the control
// (src/control-presence.ts); a control the user is dragging keeps the user's value. Otherwise the file is
// simply there for the next page load.
import { ruleSummary, variantInfo, variants, VARIANTS_USAGE } from './variants';
import { currentSeed, provisional } from './seed';
import type { SeedState } from '../seed-rules';
import { missingVariantDefault } from '../seed';
import { ARCHIVE_COMMANDS, ARCHIVE_USAGE, archive, type ArchiveCommand } from './archive';
import { DISCARD_USAGE, discard } from './discard';
import { ORGANIZE_COMMANDS, ORGANIZE_USAGE, organize } from './organize';
import { MAX_CONTROLS_PER_SECTION, MAX_SECTIONS_PER_SUBJECT, capacity } from './rules';
import { CommandError, findWork, findSubject, parseValue, readSubjects, resolveControl, sameJson, planEdits, type StageSubjectEdit, type Control, type Subject, type Work } from './subjects';

const FILE_COMMANDS = ['list', 'get', 'set', ...ORGANIZE_COMMANDS] as const;
type FileCommand = (typeof FILE_COMMANDS)[number];
export const COMMANDS = [...FILE_COMMANDS, 'variants', 'batch', 'add', 'copy', ...ARCHIVE_COMMANDS, 'save', 'discard'] as const;

// File-only commands do not need the source parser or writer.
export async function commandUsage() {
  const { ADD_USAGE, COPY_USAGE } = await import('./add');
  const { SAVE_USAGE } = await import('./save');
  return `  mallestudio list [--brief] [<text>] [--json]       every Subject, Section and control: key "label" = value (default) type and range;
                                                    --brief keeps the structure for a tidy check and omits current values
                                                    <text> keeps the ones whose label, key or Section contains it
  mallestudio get <subject[.control]>... [--json]    current and default values
  mallestudio set <subject.control> <value>...       change values (all or none) by key or exact <subject:label>
  mallestudio batch '<JSON array of commands>'       list, get, set, move, label, hint and section together. Each command
                                                    is an array of strings. Check all steps before writing any file.
${VARIANTS_USAGE}
${ADD_USAGE}
${ORGANIZE_USAGE}
  move, label, hint, section: put --brief immediately after the command for just "ok" on success
${COPY_USAGE}
${ARCHIVE_USAGE}
${SAVE_USAGE}
${DISCARD_USAGE}
  options: --root <project> (default: the nearest folder with dialstudio/works or dialstudio/studio.json)
           --work <id> (required when the Studio has no "default" Work; put it on batch itself)
           -- ends global options (e.g. mallestudio set -- hero.title --work=night)`;
}

export type CommandResult = { code: number; out: string; err: string };

/** Most commands name every Subject they need. Keep full discovery for searches,
 * source edits and moves whose Subject cannot be inferred from the first argument. */
function requestedSubjects(command: (typeof COMMANDS)[number], args: string[]): Set<string> | undefined {
  const owner = (name: string) => name.split(/[.:]/, 1)[0];
  if (command === 'variants') return new Set(args.slice(0, 1));
  if (command === 'get') return new Set(args.map(owner));
  if (command === 'set') return new Set(args.filter((_, i) => i % 2 === 0).map(owner));
  if (args[0] === '--brief') args = args.slice(1);
  if (!args[0] || args[0].startsWith('--')) return;
  if (command === 'section' || command === 'hint' || command === 'label') return new Set([owner(args[0])]);
  if (command === 'move') {
    const subject = owner(args[0]);
    // An explicit cross-Subject move or anchor must keep the usual refusal.
    if (args.every(arg => !arg.includes('.') || owner(arg) === subject)) return new Set([subject]);
  }
}

/** A Seed selects a whole Work. Keep discovery local for ordinary sets. */
function commandSubjects(work: Work, wanted: Set<string> | undefined, sets: string[][]) {
  const subjects = readSubjects(work, wanted);
  if (!wanted || !sets.length) return subjects;
  const isTarget = (control: Control) => control.type === 'seed' && sets.some(args =>
    args.some((name, i) => i % 2 === 0 && (name === control.path || name.startsWith(control.path.split('.')[0] + ':'))));
  return subjects.some(subject => subject.controls.some(isTarget)) ? readSubjects(work) : subjects;
}

/** Run one of COMMANDS. Never throws: failures come back as one `error: …` line and a non-zero code. */
export async function runCommand(command: (typeof COMMANDS)[number], argv: string[], cwd: string): Promise<CommandResult> {
  try {
    const { args, json, root, work: id } = parseOptions(command, argv);
    if (command === 'variants' && args.includes('--help')) return { code: 0, out: VARIANTS_USAGE + '\n', err: '' };
    const work = findWork(cwd, root, id);
    if (command === 'batch') return { code: 0, out: await batch(work, args, json), err: '' };
    const subjects = commandSubjects(work, requestedSubjects(command, args), command === 'set' ? [args] : []);
    if (command === 'save') {
      const { save, notSavedError } = await import('./save');
      // Saving can partly succeed: the report says what was saved and what was not, and exits 1 when anything was not.
      const { out, notSaved } = await save(work, subjects, args, json);
      return { code: notSaved ? 1 : 0, out, err: notSaved ? notSavedError(notSaved) : '' };
    }
    if (command === 'add' || command === 'copy') {
      const { add, copy } = await import('./add');
      const out = command === 'add' ? await add(work, cwd, args, json, subjects) : await copy(work, args, json, subjects);
      return { code: 0, out, err: '' };
    }
    const { stage, commit } = planEdits(work);
    let out: string;
    if (command === 'variants') out = variants(subjects, args, json, stage);
    else if (command === 'discard') out = discard(subjects, args, json, control => valueText(control, false), stage);
    else if ((ARCHIVE_COMMANDS as readonly string[]).includes(command)) out = archive(command as ArchiveCommand, subjects, args, json, stage);
    else out = fileCommand(command as FileCommand, subjects, args, json, stage);
    await commit();
    return { code: 0, out, err: '' };
  } catch (error) {
    if (error instanceof CommandError) return { code: error.code, out: '', err: `error: ${error.message}\n` };
    return { code: 1, out: '', err: `error: ${error instanceof Error ? error.message : String(error)}\n` };
  }
}

function fileCommand(command: FileCommand, subjects: Subject[], args: string[], json: boolean, stage: StageSubjectEdit) {
  if (command === 'get') return get(subjects, args, json);
  if (command === 'set') return set(subjects, args, json, stage);
  const brief = args[0] === '--brief';
  if (brief && json) throw new CommandError('give --brief or --json, not both', 2);
  if (brief) args.shift();
  if (command === 'list') return list(subjects, args, json, brief);
  const out = organize(command, { subjects, args, json, stage });
  return brief ? 'ok\n' : out;
}

/** Keep the failing step in both syntax errors and errors from applying a valid command. */
function atStep<T>(index: number, run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof CommandError) throw new CommandError(`batch step ${index + 1}: ${error.message}`, error.code);
    throw error;
  }
}

async function batch(work: Work, args: string[], json: boolean): Promise<string> {
  const usage = new CommandError('batch needs one nonempty JSON array of commands, e.g. [["get","card.radius"]]', 2);
  if (args.length !== 1) throw usage;
  let steps: unknown;
  try { steps = JSON.parse(args[0]); } catch { throw usage; }
  if (!Array.isArray(steps) || steps.length === 0) throw usage;
  let wanted: Set<string> | undefined = new Set();
  const commands = steps.map((step, index) => atStep(index, () => {
    if (!Array.isArray(step) || !step.length || !step.every(arg => typeof arg === 'string')) {
      throw new CommandError('expected a command as an array of strings', 2);
    }
    const [name, ...argv] = step;
    const command = FILE_COMMANDS.find(item => item === name);
    if (!command) throw new CommandError(`batch accepts only ${FILE_COMMANDS.join(', ')}`, 2);
    const options = parseOptions(command, argv);
    if (options.root !== undefined || options.work !== undefined || options.json) throw new CommandError('put --root, --work and --json on batch itself', 2);
    if (wanted) {
      const keys = requestedSubjects(command, options.args);
      if (keys) for (const key of keys) wanted.add(key);
      else wanted = undefined;
    }
    return { command, args: options.args };
  }));

  const subjects = commandSubjects(work, wanted, commands.filter(c => c.command === 'set').map(c => c.args));
  const { stage, commit } = planEdits(work, subjects);
  const replies = commands.map(({ command, args }, index) =>
    atStep(index, () => fileCommand(command, subjects, args, json, stage)));
  const out = json ? JSON.stringify(replies.map(reply => JSON.parse(reply))) + '\n' : replies.join('');
  await commit();
  return out;
}

function parseOptions(command: string, argv: string[]) {
  const args: string[] = [];
  let json = false;
  let root: string | undefined;
  let work: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    // -- is also a legacy list filter or text value. Keep following options
    // active in those positions, including the Work that receives an edit.
    if (arg === '--' && !args.length && command !== 'list' && i + 1 < argv.length) {
      args.push(...argv.slice(i + 1));
      break;
    }
    // In a set pair the bare CSS token belongs to the preceding key.
    // A Work selector can precede the pairs, follow them or go between them.
    if (command === 'set' && args.length % 2 === 1 && arg === '--work') args.push(arg);
    else if (arg === '--json') json = true;
    else if (arg === '--root') {
      root = argv[++i];
      if (root === undefined) throw new CommandError('--root needs a folder', 2);
    } else if (arg.startsWith('--root=')) root = arg.slice(7);
    else if (arg === '--work' || arg.startsWith('--work=')) {
      if (work !== undefined) throw new CommandError('give --work only once', 2);
      work = arg === '--work' ? argv[++i] : arg.slice(7);
      if (!work?.trim() || work.startsWith('--')) throw new CommandError('--work needs a Work id', 2);
    } else args.push(arg);
  }
  return { args, json, root, work };
}

function list(subjects: Subject[], args: string[], json: boolean, brief: boolean): string {
  if (args.length > 1) throw new CommandError(`list takes at most one filter text; quote it if it has spaces`, 2);
  const filter = args[0]?.toLowerCase();
  const matches = (text: string | null) => !!text && text.toLowerCase().includes(filter!);
  const shown = subjects
    .map((subject) => {
      const all = !filter || matches(subject.key) || matches(subject.label);
      const match = (control: Control) => all || matches(control.key) || matches(control.label) || matches(control.section);
      return { subject, controls: subject.controls.filter(match), retired: subject.retired.filter(match) };
    })
    .filter(({ controls, retired }) => controls.length > 0 || retired.length > 0 || !filter);
  if (json) return JSON.stringify({ subjects: shown.map(({ subject, controls, retired }) => subjectJson(subject, controls, retired)) }) + '\n';
  if (!subjects.length) return 'no Subjects yet: open the page with the dev server once so they get files\n';
  if (!shown.length) return `no control matches ${JSON.stringify(args[0])}\n`;
  return shown.map(({ subject, controls, retired }) => subjectText(subject, controls, retired, brief)).join('');
}

function get(subjects: Subject[], args: string[], json: boolean): string {
  if (!args.length) throw new CommandError('get needs <subject> or <subject.control>; see: mallestudio list', 2);
  const lines: string[] = [];
  const items: unknown[] = [];
  for (const name of args) {
    if (!name.includes('.')) {
      const subject = findSubject(subjects, name);
      lines.push(subjectText(subject, subject.controls, subject.retired));
      items.push(subjectJson(subject, subject.controls, subject.retired));
      continue;
    }
    const { subject, control } = resolveControl(subjects, name);
    const state = currentSeed(subject);
    lines.push(`${control.path} = ${valueText(control)}${seedText(state, control)}\n`);
    items.push({ path: control.path, value: control.value, default: control.default, ...seedInfo(state, control) });
  }
  return json ? JSON.stringify(items) + '\n' : lines.join('');
}

function resolveSetControl(subjects: Subject[], name: string): { subject: Subject; control: Control } {
  // Only the first separator matters. A key can contain a colon, and a label can contain dots.
  const colon = name.indexOf(':');
  if (colon < 0 || name.slice(0, colon).includes('.')) return resolveControl(subjects, name);
  const subject = findSubject(subjects, name.slice(0, colon));
  const label = name.slice(colon + 1);
  const matches = subject.controls.filter((control) => control.label === label);
  if (matches.length === 1) return { subject, control: matches[0] };
  if (matches.length > 1) {
    const paths = matches.map((control) => control.path).join(', ');
    throw new CommandError(`${subject.key} has multiple controls labelled ${JSON.stringify(label)} (use a key: ${paths})`);
  }
  const reason = subject.retired.some((control) => control.label === label) ? 'only retired values' : 'no control';
  throw new CommandError(`${subject.key} has ${reason} labelled ${JSON.stringify(label)} (see: mallestudio list ${subject.key})`);
}

function set(subjects: Subject[], args: string[], json: boolean, stage: StageSubjectEdit): string {
  const usage = 'usage: mallestudio set <subject.control> <value> [<subject.control> <value>...]';
  if (!args.length) throw new CommandError(usage, 2);
  if (args.length % 2) throw new CommandError(`${args[args.length - 1]} has no value; ${usage}`, 2);
  // Check everything before writing anything.
  const changes: { subject: Subject; control: Control; value: Control['value']; note?: string }[] = [];
  const bySubject = new Map<Subject, Record<string, Control['value']>>();
  for (let i = 0; i < args.length; i += 2) {
    const { subject, control } = resolveSetControl(subjects, args[i]);
    const parsed = parseValue(control, args[i + 1]);
    const values: Record<string, Control['value']> = bySubject.get(subject) ?? Object.create(null);
    if (Object.hasOwn(values, control.key)) {
      if (!sameJson(values[control.key], parsed.value)) {
        throw new CommandError(`conflicting values for ${control.path}; give one value per control`);
      }
      continue;
    }
    values[control.key] = parsed.value;
    bySubject.set(subject, values);
    changes.push({ subject, control, ...parsed });
  }
  // An offline command has no tab's private drafts. Start the new combination
  // from defaults, preserving other Seed choices. Report every implicit change.
  const selecting = changes.some(({ control, value }) => control.type === 'seed' && value !== control.value);
  if (selecting) for (const subject of subjects) {
    if (!bySubject.has(subject)) bySubject.set(subject, Object.create(null));
  }
  const states = new Map<Subject, SeedState>();
  // A locked pair keeps its two values equal (src/pair.ts): the value set carries the other along.
  for (const [subject, values] of bySubject) {
    const prior = currentSeed(subject);
    const state = selecting ? provisional(subject.file, { ...subject.file.values, ...values }) : prior;
    const defaults = selecting ? { ...variantDefaults(subject), ...state?.generated } : undefined;
    for (const note of keepPairsLocked(subject, values, defaults)) {
      const change = changes.find((candidate) => candidate.subject === subject && candidate.control.key === note.on);
      if (change) change.note = change.note ? `${change.note}; ${note.text}` : note.text;
    }
    if (state) {
      if (state.pending) {
        const explicit = Object.keys(values).filter(k => k !== state.key);
        state.pending = { explicitKeys: [...new Set([...state.pending.explicitKeys, ...explicit])] };
      }
      states.set(subject, state);
    }
    if (defaults) for (const [key, value] of Object.entries(defaults)) {
      if (!Object.hasOwn(values, key)) values[key] = value;
    }
    if (defaults) for (const control of subject.controls) {
      const key = control.key;
      if (!Object.hasOwn(defaults, key)) continue;
      if (!sameJson(control.value, values[key]) && !changes.some(change => change.control === control)) {
        changes.push({ subject, control, value: values[key], note: 'new Seed' });
      }
    }
  }
  for (const [subject, values] of bySubject) {
    const state = states.get(subject);
    if (!selecting && sameJson(state ?? null, subject.file.seedState ?? null) && !Object.entries(values).some(([key, value]) => !sameJson(subject.file.values[key] ?? null, value))) continue;
    stage(subject, { ...subject.file, ...(state ? { seedState: state } : {}), values: { ...subject.file.values, ...values } }, `setting values of ${subject.key}`, selecting);
  }
  const pendingSubjects = [...states].filter(([, state]) => state.pending).map(([s]) => s.key);
  if (json) return JSON.stringify(changes.map(({ control, value }) => ({ path: control.path, from: control.value, to: value,
    ...(pendingSubjects.length ? { derivePending: true, pendingSubjects } : {}) }))) + '\n';
  return changes.map(({ control, value, note }) => sameJson(control.value, value)
    ? `${control.path} = ${show(value)} (unchanged)\n`
    : `${control.path} ${show(control.value)} → ${show(value)}${note ? ` (${note})` : ''}\n`).join('') +
    (pendingSubjects.length ? `Seed derive pending for ${pendingSubjects.join(', ')}. Open the page to finish calculation.\n` : '');
}

function variantDefaults(subject: Subject) {
  const defaults: Record<string, Control['value']> = Object.create(null);
  const initial = subject.file.defaults;
  const seed = subject.controls.find(control => control.type === 'seed')?.key;
  const error = missingVariantDefault(subject.key, subject.file.values, initial, seed);
  if (error) throw new CommandError(error);
  if (initial && typeof initial === 'object' && !Array.isArray(initial)) {
    for (const key of Object.keys(subject.file.values)) if (key !== seed) defaults[key] = initial[key];
  }
  return defaults;
}

/**
 * Make a set keep each locked pair of `subject` equal, adding the value that follows to `values`. Refused when both
 * values are given different values while the pair stays locked. Returns a note for the output per carried value.
 */
function keepPairsLocked(subject: Subject, values: Record<string, Control['value']>, defaults?: Record<string, Control['value']>): { on: string; text: string }[] {
  const notes: { on: string; text: string }[] = [];
  for (const pair of subject.controls) {
    if (pair.type !== 'pair' || !pair.declared?.lock || !pair.declared.keys) continue;
    const merged = { ...subject.file.values, ...defaults, ...values };
    if (merged[pair.key] !== true) continue;
    const [a, b] = pair.declared.keys;
    const path = (key: string) => `${subject.key}.${key}`;
    if (a in values && b in values) {
      if (!sameJson(values[a], values[b])) {
        throw new CommandError(`${pair.path} is locked, so ${path(a)} and ${path(b)} stay equal; give them one value, or unlock first: mallestudio set ${pair.path} unlocked`);
      }
    } else if (a in values || b in values) {
      const [from, to] = a in values ? [a, b] : [b, a];
      if (!sameJson(merged[to] ?? null, values[from])) {
        values[to] = values[from];
        notes.push({ on: from, text: `locked: ${path(to)} too` });
      } else values[to] = values[from];
    } else if (pair.key in values && !sameJson(merged[b] ?? null, merged[a] ?? null)) {
      notes.push({ on: pair.key, text: `${path(b)} follows ${path(a)}: ${show(merged[b] ?? null)} → ${show(merged[a] ?? null)}` });
      values[b] = merged[a];
    }
  }
  return notes;
}

/**
 * The Subject's line, then a line per control; controls in a Section come under a `section "<label>"` line. Retired
 * values (issue #74) come last, each on a `retired` line with the declaration its control had.
 */
function seedInfo(state: SeedState | undefined, control: Control) {
  if (!state) return {};
  return {
    effectiveDefault: state.key === control.key ? state.seed : state.generated[control.key] ?? control.default,
    generated: Object.hasOwn(state.generated, control.key),
    derivePending: !!state.pending,
  };
}

function seedText(state: SeedState | undefined, control: Control) {
  return state ? ` (Seed default ${JSON.stringify(seedInfo(state, control).effectiveDefault)}${state.pending ? ', derive pending' : ''})` : '';
}

function subjectText(subject: Subject, controls: Control[], retired: Control[], brief = false): string {
  const rules = variantInfo(subject)?.effectiveRules;
  const state = brief ? undefined : currentSeed(subject);
  const name = subject.label === null
    ? `${subject.key} (no declaration yet: open the page once to record types and ranges)`
    : `${subject.key} ${JSON.stringify(subject.label)}`;
  const head = `${name}${subject.archived ? ' archived' : ''}${limitText(subject.sections.length, MAX_SECTIONS_PER_SUBJECT, 'Sections')}\n`;
  const byLabel = new Map(subject.sections.map((entry) => [entry.label, entry]));
  let section: string | null = null;
  return head + controls.map((control) => {
    const entry = control.section === null ? undefined : byLabel.get(control.section);
    const label = control.label === null ? ' (no label)' : ` ${JSON.stringify(control.label)}`;
    const hint = control.hint === null ? '' : ` hint ${JSON.stringify(control.hint)}`;
    const opens = control.section !== null && control.section !== section
      ? `  section ${JSON.stringify(control.section)}${limitText(entry?.controls.length ?? 0, MAX_CONTROLS_PER_SECTION, 'controls')}${entry?.collapsed ? ' collapsed' : ''}\n`
      : '';
    section = control.section;
    const indent = (section === null ? '  ' : '    ') + (control.pair === null ? '' : '  ');
    // A pair without a lock has no value of its own.
    const value = brief || (control.type === 'pair' && !control.declared?.lock) ? '' : ` = ${valueText(control)}${seedText(state, control)}`;
    const declaration = control.pair === null ? declarationText(control, brief) : `value of ${control.pair}`;
    return `${opens}${indent}${control.key}${label}${value} ${declaration}${rules ? ruleSummary(subject, rules, control) : ''}${hint}\n`;
  }).join('') + retired.map((control) => {
    const label = control.label === null ? '' : ` ${JSON.stringify(control.label)}`;
    const pair = control.pair === null ? '' : `, value of ${control.pair}`;
    const value = brief ? '' : ` = ${valueText(control)}`;
    return `  retired ${control.key}${label}${value} ${declarationText(control, brief)}${pair}\n`;
  }).join('');
}

function subjectJson(subject: Subject, controls: Control[], retired: Control[]) {
  const state = currentSeed(subject);
  const declaration = (control: Control) => {
    const extra: Record<string, unknown> = {};
    for (const field of ['min', 'max', 'step', 'options', 'keys', 'ranges', 'lock', 'ruleVersion', 'rules', 'hasDerive', 'allowedTokens'] as const) if (control.declared?.[field] !== undefined) extra[field] = control.declared[field];
    if (control.pair !== null) extra.pair = control.pair;
    return extra;
  };
  return {
    key: subject.key,
    variants: variantInfo(subject),
    ...(state ? { seedState: state, derivePending: !!state.pending } : {}),
    label: subject.label,
    archived: subject.archived,
    capacity: capacity(subject.sections.length, MAX_SECTIONS_PER_SUBJECT),
    sections: subject.sections.map((section) => ({ ...section, capacity: capacity(section.controls.length, MAX_CONTROLS_PER_SECTION) })),
    controls: controls.map((control) => ({ key: control.key, path: control.path, label: control.label, hint: control.hint, section: control.section, type: control.type, value: control.value, default: control.default, ...seedInfo(state, control), ...declaration(control) })),
    ...(retired.length ? { retired: retired.map((control) => ({ key: control.key, path: control.path, label: control.label, value: control.value, default: control.default, type: control.type, ...declaration(control) })) } : {}),
  };
}

/** ` (8 Sections: full)` at a limit, ` (9 Sections: over the limit of 8)` past it, else nothing. */
function limitText(count: number, max: number, things: string): string {
  const state = capacity(count, max);
  return state === null ? '' : ` (${count} ${things}: ${state === 'full' ? 'full' : `over the limit of ${max}`})`;
}

/**
 * `60 (default 40)`, or `true (default)` when they are equal; a pair's lock reads `locked` or `unlocked`. Without
 * `withDefault`, the value alone.
 */
function valueText(control: Control, withDefault = true): string {
  const text = (value: Control['value']) => (control.type === 'pair' ? (value === true ? 'locked' : 'unlocked') : show(value));
  if (!withDefault) return text(control.value);
  return sameJson(control.value, control.default) ? `${text(control.value)} (default)` : `${text(control.value)} (default ${text(control.default)})`;
}

function declarationText(control: Control, brief: boolean): string {
  const declared = control.declared;
  if (!declared) return control.type;
  const range = (min?: number, max?: number, step?: number) => `${min}..${max}${step === undefined ? '' : ` step ${step}`}`;
  switch (declared.type) {
    case 'slider':
      return brief ? 'slider' : `slider ${range(declared.min, declared.max, declared.step)}`;
    case 'select':
      return `select ${(declared.options ?? []).map((option) => (typeof option === 'string' ? option : option.value)).join('|')}`;
    case 'pair': {
      // One range for both (a locked pair has), or each value's own: `pair x -100..100 step 1, y -50..50 step 1`.
      const keys = declared.keys ?? [];
      const ranges = (declared.ranges ?? []).map(([min, max, step]) => range(min, max, step));
      const shared = ranges.length === 2 && ranges[0] === ranges[1];
      const body = shared ? `${keys.join(', ')} ${ranges[0]}` : keys.map((key, i) => `${key} ${ranges[i] ?? ''}`.trim()).join(', ');
      return `pair ${body}${declared.lock ? ', lock' : ''}`;
    }
    case 'color': {
      // The page's color tokens it offers, as the page last listed them (Ticket #23).
      const tokens = Array.isArray(declared.tokens) ? declared.tokens : [];
      return tokens.length ? `color tokens ${tokens.join('|')}` : 'color';
    }
    default:
      return declared.type;
  }
}

function show(value: Control['value']): string {
  return JSON.stringify(value);
}
