import { isSeed, SEED_RANGE, type SeedRules } from '../seed';
import { currentSeed, provisional } from './seed';
import { CommandError, findSubject, isRecord, sameJson, type Control, type Json, type StageSubjectEdit, type Subject } from './subjects';

export const VARIANTS_USAGE = `  dialstudio variants <subject> [--sample <seed,...>] [--work <id>] [--json]
                                                    inspect rules and sample generated values before page-only derive
  dialstudio variants <subject> set [--replace] (<key>=<rule>... | --rules '<json>')
                                                    merge by key or replace all. Quote 'size=20..44/2!24,30',
                                                    'mode=day,night', 'visible=*!false' (* uses all choices)
                                                    set --replace --rules '{}' disables all rules, keeping derive
  dialstudio variants <subject> drop <key>...       remove keys from the effective rules
  dialstudio variants <subject> clear               remove the override and follow source rules again`;

export function variantInfo(subject: Subject) {
  const seed = subject.controls.find(c => c.type === 'seed');
  if (!seed) return;
  const sourceRules = seed.declared?.rules ?? {};
  const override = subject.file.seedRules as SeedRules | undefined;
  return { seedKey: seed.key, source: override === undefined ? 'source' : 'override',
    sourceRules, effectiveRules: override ?? sourceRules, hasDerive: !!seed.declared?.hasDerive };
}

export function ruleSummary(subject: Subject, rules: SeedRules, control: Control) {
  let key = control.key;
  if (control.pair) {
    const pair = subject.controls.find(c => c.key === control.pair)?.declared;
    if (pair?.lock === 'locked') key = pair.keys?.find(k => Object.hasOwn(rules, k)) ?? key;
  }
  if (!Object.hasOwn(rules, key)) return '';
  const rule = rules[key];
  const fields = rule === true ? {} : rule;
  const choices = (items: readonly unknown[]) => items.map(item => JSON.stringify(item)).join(',');
  let range = 'all';
  if ('oneOf' in fields) range = choices(fields.oneOf);
  else if (control.type === 'slider') {
    const { min, max, step } = { ...control.declared, ...fields };
    range = `${min}..${max} step ${step}`;
  }
  const excluded = fields.exclude?.length ? ' exclude ' + choices(fields.exclude) : '';
  return ' Variants ' + range + excluded;
}

function shorthand(subject: Subject, args: string[]) {
  const rules: Record<string, Json> = Object.create(null);
  for (const arg of args) {
    const equal = arg.indexOf('=');
    const key = arg.slice(0, equal);
    const control = subject.controls.find(c => c.key === key);
    if (equal < 1 || !control || Object.hasOwn(rules, key)) throw new CommandError(`Expected a unique local control key in ${arg}`);
    const [spec, omit, extra] = arg.slice(equal + 1).split('!');
    if (!spec || extra !== undefined) throw new CommandError(`Invalid rule for ${key}`);
    const number = (raw: string) => {
      if (!raw.trim() || !Number.isFinite(Number(raw))) throw new CommandError(`Invalid number for ${key}`);
      return Number(raw);
    };
    const choices = (list: string) => list.split(',').map(item => {
      if (!item) throw new CommandError(`Empty candidate for ${key}`);
      if (control.type === 'slider') return number(item);
      if (control.type === 'toggle' && (item === 'true' || item === 'false')) return item === 'true';
      return item;
    });
    const exclude: Record<string, Json> = omit === undefined ? {} : { exclude: choices(omit) };
    if (spec === '*') rules[key] = omit === undefined ? true : exclude;
    else if (control.type === 'slider' && spec.includes('..')) {
      const parts = spec.match(/^([^/]+?)\.\.([^/]+)(?:\/(.+))?$/);
      if (!parts) throw new CommandError(`Invalid range for ${key}`);
      const [, low, high, stride] = parts;
      const [min, max] = [number(low), number(high)];
      const step = stride === undefined ? undefined : number(stride);
      rules[key] = { min, max, ...(step === undefined ? {} : { step }), ...exclude };
    } else rules[key] = { oneOf: choices(spec), ...exclude };
  }
  return rules;
}

function editRules(subject: Subject, rules: SeedRules, action: string, args: string[]) {
  const usage = new CommandError(VARIANTS_USAGE, 2);
  if (action === 'clear' && !args.length) return undefined;
  if (action === 'drop' && args.length) {
    const next = { ...rules };
    for (const key of args) {
      if (!Object.hasOwn(next, key)) throw new CommandError(`No Seed rule for ${key}`);
      delete next[key];
    }
    return next;
  }
  if (action !== 'set') throw usage;
  const replace = args.includes('--replace');
  if (replace) args.splice(args.indexOf('--replace'), 1);
  if (!args.length) throw usage;
  let patch: unknown;
  if (args[0] === '--rules') {
    if (args.length !== 2) throw usage;
    try { patch = JSON.parse(args[1]); } catch { throw new CommandError('Expected JSON after --rules'); }
    if (!isRecord(patch)) throw new CommandError('--rules expects a JSON object');
  } else patch = shorthand(subject, args);
  return { ...(!replace && rules), ...patch as SeedRules };
}

// Compare to the last effective defaults, including any resolved callback.
// Pending explicit edits can equal a provisional result and still be tuning.
function applyRules(subject: Subject, seed: string, rules: SeedRules | undefined, stage: StageSubjectEdit) {
  const prior = currentSeed(subject);
  const file: Subject['file'] = { ...subject.file, values: { ...subject.file.values } };
  if (rules === undefined) delete file.seedRules;
  else file.seedRules = rules as Json;
  if (sameJson(file.seedRules, subject.file.seedRules)) return subject;
  const next = provisional(file, file.values);
  if (next) file.seedState = next;
  else delete file.seedState;
  const explicit = new Set(prior?.pending?.explicitKeys);
  for (const [key, value] of Object.entries(file.values)) {
    if (key === seed) continue;
    if (!isRecord(file.defaults) || !Object.hasOwn(file.defaults, key)) throw new CommandError(`Missing default for ${key}`);
    if (!sameJson(value, prior?.generated[key] ?? file.defaults[key])) explicit.add(key);
    if (!explicit.has(key)) file.values[key] = next?.generated[key] ?? file.defaults[key];
  }
  for (const pair of subject.controls) {
    if (pair.type !== 'pair' || !pair.declared?.keys || file.values[pair.key] !== true) continue;
    const [a, b] = pair.declared.keys;
    file.values[a] = file.values[b] = file.values[explicit.has(b) ? b : a];
    if (explicit.has(a) || explicit.has(b)) explicit.add(a).add(b);
  }
  if (next?.pending) next.pending.explicitKeys = [...explicit];
  stage(subject, file, 'changing Seed rules for ' + subject.key);
  return { ...subject, file };
}

export function variants(subjects: Subject[], args: string[], json: boolean, stage: StageSubjectEdit) {
  const [name, action, ...rest] = args;
  if (!name || (action === '--sample' && rest.length !== 1)) throw new CommandError(VARIANTS_USAGE, 2);
  let subject = findSubject(subjects, name);
  let info = variantInfo(subject);
  if (!info) throw new CommandError(`${name} has no Seed. Use dialstudio add ${name}.pattern seed 0 --label 图案`);
  if (action !== undefined && action !== '--sample') {
    subject = applyRules(subject, info.seedKey, editRules(subject, info.effectiveRules, action, rest), stage);
    info = variantInfo(subject)!;
  }
  const { seedKey, source, effectiveRules, hasDerive } = info;
  const state = currentSeed(subject);
  const samples = action !== '--sample' ? undefined : rest[0].split(',').map(raw => {
    const seed = Number(raw);
    if (!raw.trim() || !isSeed(seed)) throw new CommandError(`--sample expects ${SEED_RANGE} per Seed`);
    const result = provisional(subject.file, { ...subject.file.values, [seedKey]: seed });
    return { seed, generated: result?.generated ?? {}, ...(result?.pending ? { derivePending: true } : {}) };
  });
  if (json) return JSON.stringify({ subject: name, ...info, derivePending: !!state?.pending, samples }) + '\n';
  const callback = state?.pending ? 'derive pending on page' : hasDerive ? 'derive on page' : 'no derive';
  return `${name}.${seedKey} (${source}, ${callback}) ${JSON.stringify(effectiveRules)}\n` +
    (samples ?? []).map(s => `Seed ${s.seed}: ${JSON.stringify(s.generated)}${s.derivePending ? ' (derive pending)' : ''}\n`).join('');
}
