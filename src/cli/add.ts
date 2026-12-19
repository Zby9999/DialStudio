// `mallestudio add` (Ticket #9): one command adds a control, or a Subject.
//
//   mallestudio add hero.gap slider 8 0 32 --label 间距 --section 布局 --hint 标题与正文之间
//
// puts `gap: [8, 0, 32]` into the config of the Subject whose key is `hero` (found by key in the source, never by
// line), writes the label, hint and Section into dialstudio/works/<work>/hero.json (`structure`, docs/adr/0003),
// together with the value, default and declaration the page would write, and prints the path to read it by. The
// agent then only wires the value into its component.
//
//   mallestudio add footer --label Footer --beside hero    (or --file <file>)
//
// adds a Subject: a new useDialKit / createDialKit call right after another Subject's (same component, same scope),
// or after the imports of a vanilla module that imports mallestudio/vanilla. Anywhere else (a React file with no
// Subject yet, where a hook must go inside some component) it is refused with the line to write by hand.
//
// Everything is checked before anything is written; the source and the Subject file are then written as one change
// (writeFiles), the Subject file first, so a running page already knows the label when the hot update brings the
// control. A running page follows both: the dev server pushes the Subject file, the hot update the source.
import fs from 'node:fs';
import path from 'node:path';
import MagicString from 'magic-string';
import { parseColor } from '../color';
import { provisional } from './seed';
import { isSeed, SEED_RANGE } from '../seed';
import { referencedToken } from '../color-reference';
import { inferStep } from '../numeric';
import { DECLARING, Loader, derefNode, evalStatic, findCallSites, findKey, lineOf, unwrap, type CallSite, type Mod, type N } from '../source/module';
import { Plan, Session, Skip, fmtKey, fmtLiteral, fmtNumber, fmtString, objectQuote, ownLineIndent, quoteOf, usesAsConst } from '../source/emit';
import { createFsHost } from '../writer/host';
import { FILE_KEY, type DeclaredControl } from '../writer/protocol';
import { checkButton, checkLabel, checkPlacement } from './rules';
import { labelKindOf } from '../label-limits';
import { REMOVED_PAD_AXIS } from '../pair';
import { comesBackAs, parseRetired } from '../store/retired';
import { sameJson, CommandError, checkUnchanged, findSubject, isRecord, isTransition, nearest, subjectFilePath, writeSubjectChanges, type FileEdit, type Json, type Subject, type Work } from './subjects';

export const ADD_USAGE = `  mallestudio add <subject.control> <type> [<value>...] --label <label> [--section <Section>] [--hint <hint>] [--json]
                                                    add a control: declared in the source, labelled and placed in the
                                                    Subject file; prints the path to read it by. Types and values:
                                                      slider <default> <min> <max> [<step>]   toggle [true|false]   seed [<integer>] [--rules <json>]
                                                      text [<default>]   color [<default>]   transition [<json>]   action
                                                      select <option>... [--default <option>]  (option: value or value=label)
                                                      image [<url>...] [--default <url>]
                                                      pair <key>=<default> <key>=<default> <min> <max> [<step>]
                                                        or pair <key>=<default>,<min>,<max>[,<step>] (twice: a range each)
                                                        --names <value name>,<value name> [--lock | --locked]
                                                        (two values read by their own keys; --lock adds the lock button)
                                                    --no-code: only record it, for a config written by hand
  mallestudio add <subject> --label <English label> (--beside <subject> | --file <file>)
                                                    add a Subject next to another, or in a vanilla module;
                                                    a Subject's label is English`;

const CONTROL_USAGE = 'mallestudio add <subject.control> <type> [<value>...] --label <label> [--section <Section>] [--hint <hint>]';
const TYPES = ['slider', 'toggle', 'text', 'color', 'select', 'image', 'pair', 'transition', 'seed', 'action'] as const;
type ControlType = (typeof TYPES)[number];
const CONTROL_KEY = /^[A-Za-z][A-Za-z0-9_]*$/;
const DEFAULT_TRANSITION = { type: 'spring', visualDuration: 0.3, bounce: 0.2 };

type Options = { rules?: string; label?: string; section?: string; hint?: string; default?: string; file?: string; beside?: string; names?: string; lock?: 'locked' | 'unlocked'; noCode: boolean };

/** A control as the command will declare it. `code` writes it in the source, given the quote and `as const` style there. */
type Spec = {
  type: ControlType;
  code: (quote: string, asConst: boolean) => string;
  /** What the page mirrors into `declared.controls`; null for a button, which holds no value. */
  declared: DeclaredControl | null;
  /** Its default, which is also its first current value; undefined for a button. */
  value: Json | undefined;
  /** For the output: `slider 8 (0..32 step 1)`. */
  summary: string;
  /** A pair's two values (src/pair.ts): each a value of the Subject under its own key, with its default. */
  members?: { key: string; value: number }[];
};

/** A Subject declaration in the source. */
type Site = { key: string; site: CallSite; rel: string; line: number };

export async function add(work: Work, cwd: string, args: string[], json: boolean, subjects: Subject[]): Promise<string> {
  const { positional, options } = parseAddOptions(args);
  const [target, type, ...values] = positional;
  if (options.rules !== undefined && (!target?.includes('.') || type !== 'seed')) throw new CommandError('--rules is for a Seed', 2);
  if (!target) throw new CommandError(`usage:\n${ADD_USAGE}`, 2);
  return target.includes('.')
    ? addControl(work, target, type, values, options, json, subjects)
    : addSubject(work, cwd, target, positional.slice(1), options, json, subjects);
}

function parseAddOptions(args: string[]): { positional: string[]; options: Options } {
  const options: Options = { noCode: false };
  const positional: string[] = [];
  const valued = { '--rules': 'rules', '--label': 'label', '--section': 'section', '--hint': 'hint', '--default': 'default', '--file': 'file', '--beside': 'beside', '--names': 'names' } as const;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const eq = arg.indexOf('=');
    const name = (eq > 0 ? arg.slice(0, eq) : arg) as keyof typeof valued;
    if (name in valued) {
      const value = eq > 0 ? arg.slice(eq + 1) : args[++i];
      if (value === undefined) throw new CommandError(`${name} needs a value`, 2);
      options[valued[name]] = value;
    } else if (arg === '--no-code') options.noCode = true;
    else if (arg === '--lock') options.lock = options.lock ?? 'unlocked';
    else if (arg === '--locked') options.lock = 'locked';
    else if (/^--[a-z]/.test(arg)) throw new CommandError(`unknown option ${arg}; usage:\n${ADD_USAGE}`, 2);
    else positional.push(arg);
  }
  return { positional, options };
}

// ---------- add a control ----------

async function addControl(work: Work, target: string, type: string | undefined, values: string[], options: Options, json: boolean, subjects: Subject[]): Promise<string> {
  const project = work.root;
  const dot = target.indexOf('.');
  const subjectKey = target.slice(0, dot);
  const key = target.slice(dot + 1);
  if (!CONTROL_KEY.test(key)) throw new CommandError(`control key ${JSON.stringify(key)} must be letters, digits and "_", starting with a letter`);
  if (!type) throw new CommandError(`${target} needs a type; usage: ${CONTROL_USAGE}`, 2);
  // The XY pad was removed (#56); the pair that takes its place, with the pad's default axes.
  if (type === 'pad') {
    const axis = REMOVED_PAD_AXIS.join(',');
    throw new CommandError(`the XY pad (pad) was removed; add a position as a pair of two values read by their own keys: mallestudio add ${target} pair ${key}X=${axis} ${key}Y=${axis} --names 水平,垂直 --label <label>`, 2);
  }
  if (!(TYPES as readonly string[]).includes(type)) throw new CommandError(`unknown control type ${JSON.stringify(type)}; use ${TYPES.slice(0, -1).join(', ')} or ${TYPES[TYPES.length - 1]}`, 2);
  if (options.label === undefined) throw new CommandError(`${target} needs --label <label>: the name people see in the sidebar`, 2);
  const spec = parseSpec(target, type as ControlType, values, options);
  // A playback button is refused before its label is measured: shortening the label would not make it belong.
  if (type === 'action') checkButton(key, options.label, target);
  if (type === 'pair' && options.names === undefined) throw new CommandError(`${target} needs --names <value name>,<value name>: the name shown on each of its two values`, 2);
  if (type !== 'pair' && (options.names !== undefined || options.lock !== undefined)) throw new CommandError(`--names, --lock and --locked are for a pair`, 2);
  const label = checkLabel(labelKindOf(type), options.label, target, (said) => `--label <short label> --hint ${JSON.stringify(said)}`);
  // Each value of a pair shows a name of its own, in its short track.
  const names = spec.members ? valueNames(target, subjectKey, spec.members, options.names!) : [];
  const section = options.section === undefined ? null : checkLabel('section', options.section, target);
  const hint = options.hint?.trim() ? options.hint : null;

  const scan = await scanSource(work);
  const sites = scan.sites.filter((site) => site.key === subjectKey);
  const subject = subjects.find((candidate) => candidate.key === subjectKey);
  const duplicateSeed = () => new CommandError(`${subjectKey} can declare only one Seed`);
  if (type === 'seed' && subject?.controls.some((c) => c.type === 'seed' && c.key !== key)) throw duplicateSeed();
  if (!sites.length && !(options.noCode && subject)) throw noSubject(subjectKey, scan.sites);

  // The key must be new: in every config object of the Subject, and in the declaration the page last wrote.
  const configs: { mod: Mod; obj: N; site: Site }[] = [];
  for (const site of sites) {
    const node = site.site.configNode;
    const found = node ? derefNode(scan.loader, site.site.mod, node) : null;
    if (!found?.ok || found.node.type !== 'ObjectExpression') {
      if (options.noCode) continue;
      const quote = stringQuote(site.site.nameNode);
      throw new CommandError(`${subjectKey}'s config is not an object literal the command can change (${site.rel}:${site.line}); write ${fmtKey(key, quote)}: ${spec.code(quote, false)} into it by hand, then run the same command with --no-code to record the rest`);
    }
    if (type === 'seed') {
      const config = evalStatic(scan.loader, found.mod, found.node);
      if (typeof config === 'object' && config !== null && Object.entries(config).some(([name, c]) =>
        name !== key && typeof c === 'object' && c !== null && 'type' in c && c.type === 'seed')) throw duplicateSeed();
    }
    if (configs.some((config) => config.mod.file === found.mod.file && config.obj.start === found.node.start)) continue;
    for (const name of [key, ...(spec.members ?? []).map((member) => member.key)]) {
      const hit = findKey(scan.loader, found.mod, found.node, name);
      if (hit.where === 'none') continue;
      const at = hit.where === 'prop' ? { mod: found.mod, node: hit.prop } : hit.ref;
      throw new CommandError(`${subjectKey} already has a control "${name}" (${rel(project, at.mod.file)}:${lineOf(at.mod.text, at.node.start)})`);
    }
    configs.push({ mod: found.mod, obj: found.node, site });
  }
  const declaredControls = isRecord(subject?.file.declared) && isRecord(subject!.file.declared.controls) ? subject!.file.declared.controls : null;
  for (const name of [key, ...(spec.members ?? []).map((member) => member.key)]) {
    if (declaredControls ? name in declaredControls : subject && name in subject.file.values) {
      throw new CommandError(`${subjectKey} already has a control "${name}" (${rel(project, subject!.filePath)})`);
    }
    // A pair's values are keys of the Subject too.
    const owner = subject?.controls.find((control) => control.key === name && control.pair !== null);
    if (owner) throw new CommandError(`${subjectKey} already has a value "${name}" (in the pair ${subjectKey}.${owner.pair})`);
  }
  checkPlacement({ key: subjectKey, sections: subject?.sections ?? [] }, section, key);

  // Source: the declaration after the config's last property.
  const writes: { file: string; text: string }[] = [];
  let where: { file: string; line: number } | null = null;
  if (!options.noCode) {
    const session = new Session();
    const texts = new Map<N, string>();
    for (const { mod, obj, site } of configs) {
      const quote = objectQuote(obj, stringQuote(site.site.nameNode));
      const text = spec.code(quote, usesAsConst(mod, obj));
      texts.set(obj, `${fmtKey(key, quote)}: ${text}`);
      const plan = new Plan();
      plan.insert(mod, obj, key, text);
      try {
        session.commit(plan);
      } catch (error) {
        if (error instanceof Skip) throw new CommandError(`${subjectKey}.${key} can't be added to ${rel(project, mod.file)}: ${error.message}`);
        throw error;
      }
    }
    const files = session.finish();
    writes.push(...files);
    const first = configs[0];
    const after = files.find((file) => file.file === first.mod.file)!.text;
    where = { file: rel(project, first.mod.file), line: lineOf(after, after.indexOf(texts.get(first.obj)!, first.obj.start)) };
  }

  // Subject file: value, default, declaration, label, hint, Section.
  const subjectLabel = sites.map((site) => site.site.name).find((name): name is string => typeof name === 'string') ?? subject?.label ?? subjectKey;
  const { restored, ...subjectWrite } = subjectFileWithControl(work, subjectKey, subject, subjectLabel, key, spec, { label, hint }, section, names);
  writes.unshift(subjectWrite);
  await scan.publish(writes, `adding ${subjectKey}.${key}`, subject);

  const code = spec.members
    ? spec.members.map((member) => codePath(sites[0], member.key) ?? `${subjectKey}.${member.key}`).join(', ') + (options.lock ? `; ${codePath(sites[0], key) ?? `${subjectKey}.${key}`} is true while locked` : '')
    : codePath(sites[0], key) ?? `${subjectKey}.${key}`;
  const path_ = `${subjectKey}.${key}`;
  if (json) return JSON.stringify({ path: path_, code, type: spec.type, default: spec.value ?? null, label, hint, section, file: where?.file ?? null, line: where?.line ?? null }) + '\n';
  const placed = `${spec.summary} ${JSON.stringify(label)}${section === null ? '' : ` in section ${JSON.stringify(section)}`}`;
  const head = where
    ? `added ${path_} ${placed} (${where.file}:${where.line})`
    : `recorded ${path_} ${placed} (source not changed: declare ${fmtKey(key, "'")}: ${spec.code("'", false)} in it)`;
  const back = restored.map((entry) => `back from retired: ${subjectKey}.${entry.key} = ${JSON.stringify(entry.value)}\n`).join('');
  return `${head}\nin code: ${code}\n${back}`;
}

/**
 * The Subject file with the new control: created when the Subject has none yet; every other field kept. A value key
 * that is retired (issue #74) with a compatible type takes its retired value back, with the default it was tuned
 * from, so the page reconciles it against the new default as it would on its own; `restored` lists those.
 */
function subjectFileWithControl(
  work: Work, subjectKey: string, subject: Subject | undefined, subjectLabel: string,
  key: string, spec: Spec, words: { label: string; hint: string | null }, section: string | null, names: string[] = [],
): { file: string; text: string; restored: { key: string; value: Json }[] } {
  if (!FILE_KEY.test(subjectKey)) throw new CommandError(`Subject key ${JSON.stringify(subjectKey)} can't name a file; fix its { id } in the source first`);
  const project = work.root;
  const filePath = subjectFilePath(work, subjectKey);
  if (!subject && fs.existsSync(filePath)) throw new CommandError(`${rel(project, filePath)} is not a Subject file the command can read; fix or remove it first`);
  const file: Record<string, Json> = subject
    ? structuredClone(subject.file)
    : { values: {}, defaults: {}, declared: { label: subjectLabel, controls: {} } };
  const where = rel(project, filePath);
  const values: [string, Json][] = [...(spec.members ?? []).map((member): [string, Json] => [member.key, member.value]), ...(spec.value === undefined ? [] : [[key, spec.value] as [string, Json]])];
  const retired = parseRetired(file.retired);
  const restored: { key: string; value: Json }[] = [];
  for (const [name, value] of values) {
    const entry = retired[name];
    // A pair's values are sliders; its own key, the lock, is the pair.
    const back = entry !== undefined && comesBackAs(entry, name === key ? spec.declared?.type : 'slider', value);
    (file.values as Record<string, Json>)[name] = back ? entry.value as Json : value;
    if (file.defaults === undefined) file.defaults = {};
    if (isRecord(file.defaults)) file.defaults[name] = back && 'default' in entry ? entry.default as Json : value;
    if (!back) continue;
    restored.push({ key: name, value: entry.value as Json });
    delete (file.retired as Record<string, Json>)[name];
  }
  if (isRecord(file.retired) && !Object.keys(file.retired).length) delete file.retired;
  if (spec.declared && isRecord(file.declared) && isRecord(file.declared.controls)) file.declared.controls[key] = spec.declared as unknown as Json;

  if (spec.declared?.type === 'seed' && spec.declared.rules !== undefined) {
    const current = file.values as Record<string, Json>;
    const state = provisional(file, current);
    if (!state || !isRecord(file.defaults)) throw new CommandError('Open the page to record the Subject declaration first.');
    file.defaults[key] = spec.value!;
    file.seedState = state;
    for (const [path, generated] of Object.entries(state.generated)) {
      if (sameJson(current[path], file.defaults[path])) current[path] = generated;
    }
  }

  const structure = file.structure ?? {};
  if (!isRecord(structure)) throw new CommandError(`"structure" in ${where} is not an object; fix it first`);
  if (section !== null) {
    const sections = structure.sections ?? [];
    if (!Array.isArray(sections)) throw new CommandError(`"structure.sections" in ${where} is not a list; fix it first`);
    // A key left in a Section by a control that is gone would be listed twice.
    for (const candidate of sections) {
      if (isRecord(candidate) && Array.isArray(candidate.controls)) candidate.controls = candidate.controls.filter((item) => item !== key);
    }
    const entry = sections.find((candidate) => isRecord(candidate) && candidate.label === section);
    if (entry && isRecord(entry)) {
      if (entry.controls === undefined) entry.controls = [];
      if (!Array.isArray(entry.controls)) throw new CommandError(`Section "${section}" in ${where} has no list of controls; fix it first`);
      entry.controls.push(key);
    } else sections.push({ label: section, controls: [key] });
    structure.sections = sections;
  }
  const controls = structure.controls ?? {};
  if (!isRecord(controls)) throw new CommandError(`"structure.controls" in ${where} is not an object; fix it first`);
  controls[key] = words.hint === null ? { label: words.label } : { label: words.label, hint: words.hint };
  (spec.members ?? []).forEach((member, i) => { controls[member.key] = { label: names[i] }; });
  delete structure.controls;
  structure.controls = controls; // after "sections"
  file.structure = structure;
  return { file: filePath, text: JSON.stringify(file, null, 2) + '\n', restored };
}

/** What the agent writes in the component to read the value, from how the declaring call's result is named. */
function codePath(site: Site | undefined, key: string): string | null {
  if (!site) return null;
  const { mod, node, callee } = site.site;
  const parent = mod.parents.get(node);
  if (parent?.type === 'VariableDeclarator' && parent.id.type === 'ObjectPattern' && callee.startsWith('use')) return `${key} (add it to the names taken from ${callee}(…))`;
  const owner = parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier' ? parent.id.name as string : null;
  if (!owner) return null;
  // Hooks return the values; createDialKit and the controllers return a controller whose values are in `.values`.
  return callee.startsWith('use') ? `${owner}.${key}` : `${owner}.values.${key}`;
}

// ---------- control types ----------

/**
 * A name to suggest for a pair whose key was one of its values (glowWidth → glowPair): the value's stem, with `Pair`
 * so it does not land on another control (glowWidth → glow would hit a colour called glow).
 */
function pairNameFor(valueKey: string): string {
  const stem = valueKey.replace(/(?:Width|Height|Top|Bottom|Left|Right|Min|Max|[A-Z])$/, '') || valueKey;
  return `${stem}Pair`;
}

function parseSpec(name: string, type: ControlType, values: string[], options: Options): Spec {
  const fail = (message: string): never => { throw new CommandError(`${name}: ${message}`); };
  const atMostOne = () => { if (values.length > 1) fail(`${type} takes one value; quote it if it has spaces`); };
  if (options.default !== undefined && type !== 'select' && type !== 'image') fail(`--default is for select and image; give the ${type}'s default as its value`);
  const typed = (quote: string, asConst: boolean, kind: string, rest: Record<string, unknown>) => {
    const entries = [`type: ${fmtString(kind, quote)}${asConst ? ' as const' : ''}`];
    for (const [field, value] of Object.entries(rest)) if (value !== undefined) entries.push(`${field}: ${fmtLiteral(value, quote)}`);
    return `{ ${entries.join(', ')} }`;
  };
  switch (type) {
    case 'seed': {
      atMostOne();
      const value = Number(values[0] ?? 0);
      if (values[0]?.trim() === '' || !isSeed(value)) fail(`Seed expects ${SEED_RANGE}`);
      let rules: DeclaredControl['rules'];
      if (options.rules !== undefined) {
        try { rules = JSON.parse(options.rules); } catch { fail('--rules expects a JSON object'); }
      }
      return { type, value, declared: { type, ...(rules === undefined ? {} : { rules, ruleVersion: 1 }) },
        code: (q, asConst) => typed(q, asConst, type, { default: value, rules }), summary: `seed ${value}` };
    }
    case 'slider': {
      const numbers = values.map(Number);
      if ((values.length !== 3 && values.length !== 4) || numbers.some((number, i) => !Number.isFinite(number) || values[i].trim() === '')) {
        fail(`slider takes <default> <min> <max> [<step>], numbers; got ${values.join(' ') || 'nothing'}`);
      }
      const [initial, min, max, step] = numbers;
      if (min >= max) fail(`min ${min} is not below max ${max}`);
      if (step !== undefined && !(step > 0)) fail(`step ${step} must be a number above 0`);
      if (initial < min || initial > max) fail(`default ${initial} is outside ${min}..${max}`);
      const resolved = step ?? inferStep(min, max);
      return {
        type,
        code: () => `[${numbers.map((number) => fmtNumber(number)).join(', ')}]`,
        declared: { type, min, max, step: resolved },
        value: initial,
        summary: `slider ${initial} (${min}..${max} step ${resolved})`,
      };
    }
    case 'toggle': {
      atMostOne();
      const text = values[0] ?? 'false';
      if (text !== 'true' && text !== 'false') fail(`toggle takes true or false, got ${JSON.stringify(text)}`);
      return { type, code: () => text, declared: { type }, value: text === 'true', summary: `toggle ${text}` };
    }
    case 'text': {
      atMostOne();
      const text = values[0] ?? '';
      // A plain string that reads as a color would become a color control (the store's rule), so it is spelled out.
      const looksLikeColor = !!parseColor(text) && text.trim().toLowerCase() !== 'transparent';
      return {
        type,
        code: (quote, asConst) => (looksLikeColor ? typed(quote, asConst, 'text', { default: text }) : fmtString(text, quote)),
        declared: { type },
        value: text,
        summary: `text ${JSON.stringify(text)}`,
      };
    }
    case 'color': {
      atMostOne();
      const text = (values[0] ?? '#000000').trim();
      // A color token reference (`var(--brand)`, Ticket #23) is taken as it is: the page knows its tokens, the command
      // line knows them only once the page has listed them, so a new control could not otherwise start on one (#25).
      const token = referencedToken(text);
      if (!token && !parseColor(text)) fail(`${JSON.stringify(values[0])} is not a color (use #rrggbb, rgb(), hsl() or oklch(), or a color token as var(--name))`);
      // A bare 'var(--brand)' or 'transparent' would not be read as a color, so those are spelled out.
      const plain = !token && text.toLowerCase() !== 'transparent';
      return {
        type,
        code: (quote, asConst) => (plain ? fmtString(text, quote) : typed(quote, asConst, 'color', { default: text })),
        declared: { type },
        value: text,
        summary: `color ${JSON.stringify(text)}`,
      };
    }
    case 'select': {
      if (!values.length) fail('select needs at least one option: select <option> [<option>...], each value or value=label');
      const options_ = values.map((text): string | { value: string; label: string } => {
        const eq = text.indexOf('=');
        if (eq < 0) return text;
        const label = checkLabel('option', text.slice(eq + 1), name);
        return { value: text.slice(0, eq), label };
      });
      const keys = options_.map((option) => (typeof option === 'string' ? option : option.value));
      const twice = keys.find((value, i) => keys.indexOf(value) !== i);
      if (twice !== undefined) fail(`option ${JSON.stringify(twice)} is listed twice`);
      if (keys.some((value) => !value)) fail('an option has no value');
      const chosen = options.default ?? keys[0];
      if (!keys.includes(chosen)) fail(`default ${JSON.stringify(chosen)} is not an option (${keys.join(', ')})`);
      return {
        type,
        code: (quote, asConst) => typed(quote, asConst, 'select', { options: options_, default: chosen === keys[0] ? undefined : chosen }),
        declared: { type, options: options_ },
        value: chosen,
        summary: `select ${JSON.stringify(chosen)}`,
      };
    }
    case 'image': {
      const chosen = options.default ?? values[0] ?? '';
      return {
        type,
        code: (quote, asConst) => typed(quote, asConst, 'image', { options: values.length ? values : undefined, default: chosen === (values[0] ?? '') ? undefined : chosen }),
        declared: values.length ? { type, options: [...values] } : { type },
        value: chosen,
        summary: `image ${JSON.stringify(chosen)}`,
      };
    }
    case 'pair': {
      // Two forms: `a=16 b=16 <min> <max> [<step>]` (one range for both), or `x=0,-100,100[,step] y=0,-50,50[,step]`
      // (each its own, like a slider's), for a position.
      const usage = `a pair takes <key>=<default> <key>=<default> <min> <max> [<step>], or <key>=<default>,<min>,<max>[,<step>] twice, with two different keys; got ${values.join(' ') || 'nothing'}`;
      const named = values.slice(0, 2).map((text) => /^([A-Za-z][A-Za-z0-9_]*)=(.+)$/.exec(text));
      if (named.length !== 2 || named.some((match) => !match) || named[0]![1] === named[1]![1]) fail(usage);
      // The pair's own key names the pair; its values are read by theirs. One name for both breaks the declaration.
      const pairKey = name.slice(name.lastIndexOf('.') + 1);
      if (named.some((match) => match![1] === pairKey)) {
        fail(`the pair and one of its values are both called ${pairKey}; give the pair a name of its own (${name.slice(0, -pairKey.length)}${pairNameFor(pairKey)} pair ${named.map((match) => `${match![1]}=…`).join(' ')})`);
      }
      const own = named.every((match) => match![2].includes(','));
      const shared = own ? null : values.slice(2);
      if (shared ? shared.length < 2 || shared.length > 3 || named.some((match) => match![2].includes(',')) : values.length !== 2) fail(usage);
      const numbers = (parts: string[]) => {
        const parsed = parts.map(Number);
        if (parts.some((part, i) => part.trim() === '' || !Number.isFinite(parsed[i]))) fail(usage);
        return parsed;
      };
      const members = named.map((match) => {
        const key = match![1];
        const [initial, min, max, step] = own ? numbers(match![2].split(',')) : [...numbers([match![2]]), ...numbers(shared!)];
        if (own && (match![2].split(',').length < 3 || match![2].split(',').length > 4)) fail(usage);
        if (min >= max) fail(`${key} min ${min} is not below max ${max}`);
        if (step !== undefined && !(step > 0)) fail(`${key} step ${step} must be a number above 0`);
        if (initial < min || initial > max) fail(`${key} default ${initial} is outside ${min}..${max}`);
        return { key, value: initial, min, max, step, resolved: step ?? inferStep(min, max) };
      });
      const [a, b] = members;
      const sameRange = a.min === b.min && a.max === b.max && a.resolved === b.resolved;
      const lock = options.lock;
      if (lock && !sameRange) fail(`a pair with a lock keeps its two values equal while locked, so they need one range; give both the same range`);
      if (lock === 'locked' && a.value !== b.value) fail(`it starts locked, so its two defaults must be equal (${a.key} ${a.value}, ${b.key} ${b.value})`);
      const of = Object.fromEntries(members.map((member) => [member.key, own ? (member.step === undefined ? [member.value, member.min, member.max] : [member.value, member.min, member.max, member.step]) : member.value]));
      const range = (member: typeof a) => `${member.min}..${member.max} step ${member.resolved}`;
      return {
        type,
        code: (quote, asConst) => typed(quote, asConst, 'pair', { of, range: own ? undefined : a.step === undefined ? [a.min, a.max] : [a.min, a.max, a.step], lock }),
        declared: { type, keys: [a.key, b.key], ranges: members.map((member): [number, number, number] => [member.min, member.max, member.resolved]), ...(lock ? { lock } : {}) },
        value: lock ? lock === 'locked' : undefined,
        summary: sameRange
          ? `pair ${members.map((member) => `${member.key} ${member.value}`).join(', ')} (${range(a)}${lock ? `, lock ${lock}` : ''})`
          : `pair ${members.map((member) => `${member.key} ${member.value} (${range(member)})`).join(', ')}`,
        members: members.map(({ key, value }) => ({ key, value })),
      };
    }
    case 'transition': {
      atMostOne();
      let transition: Record<string, unknown> = DEFAULT_TRANSITION;
      if (values.length) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(values[0]);
        } catch {
          parsed = undefined;
        }
        if (!isTransition(parsed)) fail(`a transition is JSON, e.g. ${JSON.stringify(DEFAULT_TRANSITION)}`);
        transition = parsed as Record<string, unknown>;
      }
      const { type: kind, ...rest } = transition;
      return {
        type,
        code: (quote, asConst) => typed(quote, asConst, kind as string, rest),
        declared: { type },
        value: transition as Json,
        summary: `transition ${JSON.stringify(transition)}`,
      };
    }
    case 'action':
      if (values.length) fail(`action takes no value, got ${values.join(' ')}`);
      return { type, code: (quote, asConst) => typed(quote, asConst, 'action', {}), declared: null, value: undefined, summary: 'action' };
  }
}

/** A pair's `--names 左,右`: one name per value, each held to the limit of a value's name. */
function valueNames(target: string, subjectKey: string, members: { key: string }[], text: string): string[] {
  const names = text.split(',');
  if (names.length !== members.length) throw new CommandError(`${target}: --names takes ${members.length} names separated by ",", one per value; got ${JSON.stringify(text)}`, 2);
  return names.map((name, i) => checkLabel('valueName', name, `${subjectKey}.${members[i].key}`));
}

// ---------- add a Subject ----------

async function addSubject(work: Work, cwd: string, key: string, extra: string[], options: Options, json: boolean, subjects: Subject[]): Promise<string> {
  const project = work.root;
  if (!FILE_KEY.test(key)) throw new CommandError(`Subject key ${JSON.stringify(key)} must be up to 64 letters, digits, "-" and "_", starting with a letter`);
  if (extra.length) throw new CommandError(`a new Subject takes no type or value (${extra.join(' ')}); add its controls afterwards with: mallestudio add ${key}.<control> <type> ...`, 2);
  if (options.label === undefined) throw new CommandError(`${key} needs --label <English label>: the name people see in the sidebar`, 2);
  const label = checkLabel('subject', options.label, key);
  if ((options.file === undefined) === (options.beside === undefined)) throw new CommandError('say where the new Subject goes: --file <file> or --beside <subject> (one of them)', 2);

  const scan = await scanSource(work, { newSubject: true });
  const existing = scan.sites.find((site) => site.key === key);
  if (existing) throw new CommandError(`Subject "${key}" already exists (${existing.rel}:${existing.line})`);
  const filePath = subjectFilePath(work, key);
  if (subjects.some((subject) => subject.key === key) || fs.existsSync(filePath)) throw new CommandError(`Subject "${key}" already has a file (${rel(project, filePath)})`);

  let mod: Mod;
  let beside: Site | undefined;
  if (options.beside !== undefined) {
    beside = scan.sites.find((site) => site.key === options.beside);
    if (!beside) throw noSubject(options.beside, scan.sites);
    mod = beside.site.mod;
  } else {
    const file = path.resolve(cwd, options.file!);
    if (!fs.existsSync(file)) throw new CommandError(`no file ${options.file}`);
    const loaded = scan.host.files.isProjectFile(file) ? await scan.loader.preload(file) : null;
    if (!loaded) throw new CommandError(`${options.file} is not a source file of this project the command can read (${scan.loader.failures.get(file) ?? 'outside it, ignored, or not .js, .jsx, .ts, .tsx or .html'})`);
    mod = loaded;
    const here = scan.sites.filter((site) => site.site.mod.file === mod.file).sort((a, b) => a.site.node.start - b.site.node.start);
    if (here.length > 1) throw new CommandError(`${rel(project, mod.file)} declares several Subjects (${here.map((site) => site.key).join(', ')}); say which one the new one goes beside: --beside <subject>`);
    beside = here[0];
  }

  const where = rel(project, mod.file);
  const name = variableName(key, mod.text);
  const ms = new MagicString(mod.text);
  let statement: string;
  let at: number;
  if (beside) {
    const { site } = beside;
    const quote = stringQuote(site.nameNode);
    const callee = unwrap(site.node.callee)!;
    statement = `const ${name} = ${mod.text.slice(callee.start, callee.end)}(${fmtString(label, quote)}, {}, { id: ${fmtString(key, quote)} });`;
    at = insertBeside(ms, beside, statement);
  } else {
    const vanilla = (mod.ast.program.body as N[]).find((node) => node.type === 'ImportDeclaration' && node.source.value === 'mallestudio/vanilla' && node.importKind !== 'type');
    const react = /\.[jt]sx$/i.test(mod.file) || [...mod.dialkitImports.values()].some((entry) => entry.source === 'mallestudio');
    if (!vanilla || mod.blocks) {
      if (react) {
        throw new CommandError(`${where} has no Subject to put ${key} beside, and a hook must go inside a component; add this line to the component that uses it: const ${name} = useDialKit(${fmtString(label, "'")}, {}, { id: ${fmtString(key, "'")} }); (import { useDialKit } from 'mallestudio')`);
      }
      throw new CommandError(`${where} has no Subject to put ${key} beside and does not import mallestudio/vanilla; add this line where the page sets up its Subjects: const ${name} = createDialKit(${fmtString(label, "'")}, {}, { id: ${fmtString(key, "'")} }); (DialKit.createDialKit on a site without a bundler)`);
    }
    const specifiers = vanilla.specifiers as N[];
    const quote = quoteOf(vanilla.source) ?? "'";
    const named = specifiers.find((specifier) => specifier.type === 'ImportSpecifier' && (specifier.imported.name ?? specifier.imported.value) === 'createDialKit');
    const namespace = specifiers.find((specifier) => specifier.type === 'ImportNamespaceSpecifier');
    const last = [...specifiers].reverse().find((specifier) => specifier.type === 'ImportSpecifier');
    let callee: string;
    if (named) callee = named.local.name;
    else if (namespace) callee = `${namespace.local.name}.createDialKit`;
    else if (last && !/\bcreateDialKit\b/.test(mod.text)) {
      callee = 'createDialKit';
      ms.appendLeft(last.end, ', createDialKit');
    } else {
      throw new CommandError(`${where} has no named import from mallestudio/vanilla to add createDialKit to; add these lines by hand: import { createDialKit } from 'mallestudio/vanilla'; const ${name} = createDialKit(${fmtString(label, "'")}, {}, { id: ${fmtString(key, "'")} });`);
    }
    statement = `const ${name} = ${callee}(${fmtString(label, quote)}, {}, { id: ${fmtString(key, quote)} });`;
    const lastImport = [...(mod.ast.program.body as N[])].reverse().find((node) => node.type === 'ImportDeclaration')!;
    at = lineEndAfter(mod.text, lastImport.end);
    ms.appendLeft(at, `${mod.eol}${mod.eol}${statement}`);
  }
  const text = ms.toString();
  const line = lineOf(text, text.indexOf(statement, at));
  const file = { values: {}, defaults: {}, declared: { label, controls: {} } };
  await scan.publish([{ file: filePath, text: JSON.stringify(file, null, 2) + '\n' }, { file: mod.file, text }], `adding ${key}`);

  if (json) return JSON.stringify({ subject: key, label, code: name, file: where, line }) + '\n';
  return `added Subject ${key} ${JSON.stringify(label)} (${where}:${line})\nadd controls: mallestudio add ${key}.<control> <type> ... --label <label>\n`;
}

/** Put `statement` on its own line after the statement declaring `beside`, indented like it; where it went. */
function insertBeside(ms: MagicString, beside: Site, statement: string): number {
  const { site } = beside;
  const mod = site.mod;
  const host = site.node.type === 'CallExpression' && site.nameNode === site.node.arguments[0] ? statementOf(mod, site.node) : null;
  if (!host) throw new CommandError(`${beside.key} is not declared in a statement of its own (${beside.rel}:${beside.line}), so there is no safe place beside it; add this line by hand: ${statement}`);
  const at = lineEndAfter(mod.text, host.end);
  ms.appendLeft(at, `${mod.eol}${ownLineIndent(mod.text, host.start) ?? ''}${statement}`);
  return at;
}

/** The statement a declaring call is part of, when that statement sits directly in a block or the module. */
function statementOf(mod: Mod, call: N): N | null {
  let node = call;
  for (let parent = mod.parents.get(node); parent; node = parent, parent = mod.parents.get(node)) {
    if (parent.type === 'Program' || parent.type === 'BlockStatement' || parent.type === 'StaticBlock') {
      return ['VariableDeclaration', 'ExpressionStatement', 'ExportNamedDeclaration'].includes(node.type) ? node : null;
    }
    // A call inside a function, a condition or a JSX expression has no statement of its own to sit beside.
    if (!['VariableDeclarator', 'VariableDeclaration', 'ExportNamedDeclaration', 'ExpressionStatement', 'AwaitExpression', 'TSAsExpression', 'TSSatisfiesExpression', 'ParenthesizedExpression'].includes(parent.type)) return null;
  }
  return null;
}

/** Where to append after `end`: the end of its line when only a comment or spaces follow, else `end` itself. */
function lineEndAfter(text: string, end: number): number {
  let lineEnd = text.indexOf('\n', end);
  if (lineEnd < 0) lineEnd = text.length;
  if (text[lineEnd - 1] === '\r') lineEnd--;
  return /^[ \t]*(\/\/.*)?$/.test(text.slice(end, lineEnd)) ? lineEnd : end;
}

const RESERVED = new Set('break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static implements interface package private protected public await arguments eval'.split(' '));

/** A variable for the new Subject: its key in camelCase, or with "Params" after it when the file already uses that name. */
function variableName(key: string, text: string): string {
  const base = key.replace(/[-_]+([A-Za-z0-9])/g, (_, c: string) => c.toUpperCase()).replace(/[-_]/g, '');
  const used = (name: string) => RESERVED.has(name) || new RegExp(`(^|[^\\w$])${name.replace(/\$/g, '\\$')}($|[^\\w$])`).test(text);
  for (const candidate of [base, `${base}Params`]) if (!used(candidate)) return candidate;
  for (let n = 2; ; n++) if (!used(`${base}Params${n}`)) return `${base}Params${n}`;
}

// ---------- the source, as the command sees it ----------

/** Every Subject declaration in the project's source (useDialKit, createDialKit and the controllers, with an `id`). */
async function scanSource(work: Work, { newSubject = false } = {}) {
  const project = work.root;
  const host = createFsHost(project);
  const loader = new Loader(host);
  const sites: Site[] = [];
  for (const file of await host.candidates()) {
    // A preceding import may have loaded this module already. Keep the text
    // the parser saw as the host's baseline for the final comparison.
    const text = loader.loaded.get(file)?.text ?? (host.read(file) as string | null);
    if (text === null) continue;
    // A new key must be absent project-wide. Another Work can place its
    // first Subject in a module that contained no call during this scan.
    if (newSubject) host.dependOn?.(file);
    if (!DECLARING.test(text)) continue;
    const mod = await loader.preload(file);
    if (!mod) continue;
    for (const site of findCallSites(loader, mod)) {
      if (site.kind !== 'panel' || typeof site.id !== 'string') continue;
      sites.push({ key: site.id, site, rel: rel(project, file), line: lineOf(mod.text, site.node.start) });
    }
  }
  function publish(writes: FileEdit[], what: string, original?: Subject) {
    const [target, ...sources] = writes;
    return writeSubjectChanges(work, [target], () => {
      if (original) checkUnchanged(original, what);
      if (original?.filePath !== target.file && fs.lstatSync(target.file, { throwIfNoEntry: false })) {
        throw new CommandError(`${rel(project, target.file)} appeared while ${what}. Run the command again.`);
      }
    }, { host, sources });
  }
  return { host, loader, sites, publish };
}

function noSubject(key: string, sites: Site[]): CommandError {
  const keys = [...new Set(sites.map((site) => site.key))].sort();
  const near = nearest(key, keys);
  if (near) return new CommandError(`no Subject "${key}" in the source; did you mean ${near}?`);
  const known = keys.length ? ` (Subjects: ${keys.join(', ')})` : '';
  return new CommandError(`no Subject "${key}" in the source${known}; to make one: mallestudio add ${key} --label <English label> --file <file>`);
}

/** The quote a call's label is written with, for new strings beside it. */
function stringQuote(node: N | undefined): string {
  const quote = quoteOf(node);
  return quote === '"' ? '"' : "'";
}

function rel(project: string, file: string): string {
  return path.relative(project, file).split(path.sep).join('/');
}

// ---------- copy a Subject ----------

export const COPY_USAGE = `  mallestudio copy <subject> <new key> --label <English label>
                                                    a new Subject beside it with the same controls, Sections and
                                                    labels and, from then on, values of its own`;

/**
 * `mallestudio copy hero heroHover --label "Hero hover"` (Ticket #10): declares heroHover right after hero's declaration,
 * with the same config (the same text; a config kept in a constant is named, so both declare the same controls) and
 * hero's options with the new id, and gives it a Subject file that starts as a copy of hero's: values, defaults,
 * declaration and structure. From then on its values are its own.
 */
export async function copy(work: Work, args: string[], json: boolean, subjects: Subject[]): Promise<string> {
  const project = work.root;
  const { positional, options } = parseAddOptions(args);
  if (positional.length !== 2) throw new CommandError('usage: mallestudio copy <subject> <new key> --label <English label>', 2);
  const [from, key] = positional;
  if (options.rules !== undefined || options.file !== undefined || options.beside !== undefined || options.section !== undefined || options.hint !== undefined || options.default !== undefined || options.noCode) {
    throw new CommandError('copy takes only --label; the copy goes right after the Subject it copies', 2);
  }
  if (!FILE_KEY.test(key)) throw new CommandError(`Subject key ${JSON.stringify(key)} must be up to 64 letters, digits, "-" and "_", starting with a letter`);
  if (options.label === undefined) throw new CommandError(`${key} needs --label <English label>: the name people see in the sidebar`, 2);
  const label = checkLabel('subject', options.label, key);
  const scan = await scanSource(work, { newSubject: true });
  if (!subjects.some((subject) => subject.key === from) && scan.sites.some((site) => site.key === from)) {
    throw new CommandError(`${from} has no Subject file yet to copy values from; open the page with the dev server once`);
  }
  const original = findSubject(subjects, from);
  const existing = scan.sites.find((site) => site.key === key);
  if (existing) throw new CommandError(`Subject "${key}" already exists (${existing.rel}:${existing.line})`);
  const filePath = subjectFilePath(work, key);
  if (subjects.some((subject) => subject.key === key) || fs.existsSync(filePath)) throw new CommandError(`Subject "${key}" already has a file (${rel(project, filePath)})`);
  const beside = scan.sites.find((site) => site.key === from);
  if (!beside) throw noSubject(from, scan.sites);

  const { site } = beside;
  const mod = site.mod;
  const quote = stringQuote(site.nameNode);
  const callee = unwrap(site.node.callee)!;
  // A copy may reuse an imported config. Track the chain even though the
  // declaration below copies the local name verbatim.
  if (site.configNode) derefNode(scan.loader, mod, site.configNode);
  const config = site.configNode ? mod.text.slice(site.configNode.start, site.configNode.end) : '{}';
  const name = variableName(key, mod.text);
  const statement = `const ${name} = ${mod.text.slice(callee.start, callee.end)}(${fmtString(label, quote)}, ${config}, ${optionsWithId(mod, site.node.arguments?.[2], key, quote)});`;
  const ms = new MagicString(mod.text);
  const at = insertBeside(ms, beside, statement);
  const text = ms.toString();
  const line = lineOf(text, text.indexOf(statement, at));
  const where = rel(project, mod.file);
  const file = structuredClone(original.file) as Record<string, Json>;
  if (isRecord(file.declared)) file.declared.label = label;
  else file.declared = { label, controls: {} };
  await scan.publish([{ file: filePath, text: JSON.stringify(file, null, 2) + '\n' }, { file: mod.file, text }], `copying ${from}`, original);

  if (json) return JSON.stringify({ subject: key, from, label, code: name, file: where, line }) + '\n';
  return `copied ${from} to ${key} ${JSON.stringify(label)} (${where}:${line})\nin code: ${name}\n`;
}

/** The options argument of a declaration, as text, with its `id` set to `key`; `{ id: key }` when it is not a literal. */
function optionsWithId(mod: Mod, node: N | undefined, key: string, quote: string): string {
  const id = fmtString(key, quote);
  if (!node || node.type !== 'ObjectExpression') return `{ id: ${id} }`;
  const prop = (node.properties as N[]).find((candidate) => candidate.type === 'ObjectProperty' && !candidate.computed && (candidate.key.name ?? candidate.key.value) === 'id');
  if (!prop || prop.shorthand) return `{ id: ${id} }`;
  return mod.text.slice(node.start, prop.value.start) + id + mod.text.slice(prop.value.end, node.end);
}
