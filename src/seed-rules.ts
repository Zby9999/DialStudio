import { parseColor } from './color';
import { referencedToken, tokenReference } from './color-reference';
import { enforcePairLocks } from './pair';
import { roundValue } from './numeric';
import { isSeed, type SeedDerive, type SeedRule, type SeedRules, type SeedRuleValue } from './seed';
import { valueOwners } from './store/retired';
import type { DeclaredControl, DeclaredSubject } from './writer/protocol';

export type SeedState = {
  version: 1;
  key: string;
  seed: number;
  generated: Record<string, SeedRuleValue>;
  pending?: { explicitKeys: string[] };
};

// The CLI and an unmounted Subject both lack the page's callback. Carry
// edits across a rule change even if they equal a provisional result.
export function retunedValues<V>(
  controls: DeclaredSubject['controls'], defaults: Record<string, V>, values: Record<string, V>,
  prior: SeedState | undefined, next: SeedState | undefined, same: (a: V, b: V | SeedRuleValue) => boolean,
) {
  const result: Record<string, V | SeedRuleValue> = { ...values };
  const explicit = new Set(prior?.pending?.explicitKeys);
  for (const [key, value] of Object.entries(values)) {
    if (key === (next ?? prior)?.key) continue;
    if (!same(value, prior?.generated[key] ?? defaults[key])) explicit.add(key);
    if (!explicit.has(key)) result[key] = next?.generated[key] ?? defaults[key];
  }
  const touched = new Set(explicit);
  for (const [lockKey, pair] of Object.entries(controls)) {
    if (pair.type !== 'pair' || !pair.keys || values[lockKey] !== true) continue;
    const [a, b] = pair.keys;
    enforcePairLocks([{ lockKey, valueKeys: pair.keys }], result, touched.add(lockKey));
    if (explicit.has(a) || explicit.has(b)) explicit.add(a).add(b);
  }
  if (next?.pending) next.pending.explicitKeys = [...explicit];
  return result;
}

const words = 0x100000000;
const encoder = new TextEncoder();

function indexFor(seed: number, key: string, count: number): number {
  if (!Number.isInteger(count) || count < 1 || count > words) throw Error('expected 1 to 2^32 candidates');
  const limit = Math.floor(words / count) * count;
  for (let attempt = 0; ; attempt++) {
    let h = 0x811c9dc5;
    for (const byte of encoder.encode(JSON.stringify([1, seed | 0, key, attempt]))) {
      h = Math.imul(h ^ byte, 0x01000193);
    }
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    const word = (h ^ (h >>> 16)) >>> 0;
    if (word < limit) return word % count;
  }
}

function onGrid(value: unknown, control: DeclaredControl): value is number {
  return typeof value === 'number' && Number.isFinite(value) &&
    roundValue(value, control.step!, control.min, control.max) === value;
}

function numeric(seed: number, key: string, control: DeclaredControl, rule: SeedRule) {
  const { min = control.min!, max = control.max!, step = control.step!, exclude = [] } =
    (rule === true ? {} : rule) as { min?: number; max?: number; step?: number; exclude?: number[] };
  if (![min, max, step, control.min, control.max, control.step].every(Number.isFinite) ||
      !onGrid(min, control) || !onGrid(max, control) || min > max || step <= 0 || control.step! <= 0 ||
      Math.abs(step / control.step! - Math.round(step / control.step!)) > 1e-8 || step < control.step!) {
    throw Error('invalid Seed range or step');
  }
  // The upper endpoint remains reachable even for a partial final interval.
  const last = Math.ceil(Number(((max - min) / step).toPrecision(14)));
  const at = (i: number) => i === last ? max : roundValue(min + i * step, step, min, max);
  if (last >= words) throw Error('numeric range exceeds 2^32 candidates');
  const excluded = new Set<number>();
  for (const value of exclude) {
    const i = value === max ? last : Math.round((value - min) / step);
    if (!onGrid(value, control) || i < 0 || i > last || at(i) !== value) throw Error('invalid exclusion');
    excluded.add(i);
  }
  let index = indexFor(seed, key, last + 1 - excluded.size);
  for (const skipped of [...excluded].sort((a, b) => a - b)) {
    if (skipped > index) break;
    index++;
  }
  return at(index);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && Object.prototype.toString.call(value) === '[object Object]' &&
    (Object.getPrototypeOf(value) === null || Object.getPrototypeOf(Object.getPrototypeOf(value)) === null);
}

function legal(control: DeclaredControl | undefined, value: unknown): value is SeedRuleValue {
  switch (control?.type) {
    case 'slider': return onGrid(value, control);
    case 'toggle': return typeof value === 'boolean';
    case 'select':
    case 'image': return typeof value === 'string' && !!control.options?.some(o => (typeof o === 'string' ? o : o.value) === value);
    case 'text': return typeof value === 'string';
    case 'color': {
      if (typeof value !== 'string') return false;
      const name = referencedToken(value);
      return name ? value === tokenReference(name) && !name.startsWith('--dial-') &&
        (!control.allowedTokens || control.allowedTokens.includes(name)) : !!parseColor(value);
    }
    case 'transition': {
      if (!record(value)) return false;
      if (value.type === 'easing') return Object.keys(value).length === 3 && Number.isFinite(value.duration) &&
        Array.isArray(value.ease) && value.ease.length === 4 && Array.from(value.ease).every(Number.isFinite);
      const fields = ['stiffness', 'damping', 'mass', 'bounce', 'visualDuration'];
      return value.type === 'spring' && Object.entries(value).every(([k, v]) => k === 'type' || (fields.includes(k) && Number.isFinite(v)));
    }
    default: return false;
  }
}

function candidate(seed: number, key: string, control: DeclaredControl | undefined, rule: SeedRule): SeedRuleValue {
  if (!control || !['slider', 'toggle', 'select', 'image', 'color', 'text', 'transition'].includes(control.type) ||
      (control.type === 'image' && !control.options?.length)) throw Error('unsupported target');
  if (rule !== true && !record(rule)) throw Error('expected true or a rule object');
  const fields = rule === true ? {} : rule;
  const explicit = 'oneOf' in fields;
  const range = control.type === 'slider' && !explicit;
  const allowed = range ? ['min', 'max', 'step', 'exclude'] : ['oneOf', 'exclude'];
  if (Object.keys(fields).some(k => !allowed.includes(k)) || ('exclude' in fields && !Array.isArray(fields.exclude))) {
    throw Error('unknown or conflicting fields');
  }
  if (range) return numeric(seed, key, control, rule);
  if (!explicit && rule !== true && !('exclude' in fields)) throw Error('expected oneOf or exclude');
  const choices = explicit ? fields.oneOf : control.type === 'toggle' ? [false, true] :
    control.options?.map(o => typeof o === 'string' ? o : o.value);
  if (!Array.isArray(choices) || !choices.length || !Array.from(choices).every(v => legal(control, v))) {
    throw Error('expected valid oneOf candidates');
  }
  const excluded = 'exclude' in fields ? fields.exclude ?? [] : [];
  const same = (a: unknown, b: unknown) => a === b || (record(a) && record(b) &&
    Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => JSON.stringify(a[k]) === JSON.stringify(b[k])));
  if (excluded.some(v => !choices.some(c => same(c, v)))) throw Error('invalid exclusion');
  const remaining = choices.filter(c => !excluded.some(v => same(c, v)));
  return remaining[indexFor(seed, key, remaining.length)];
}

export function validGenerated(controls: DeclaredSubject['controls'], generated: Record<string, unknown>, expected: SeedState) {
  const owners = valueOwners(controls);
  return Object.keys(expected.generated).every(k => Object.prototype.hasOwnProperty.call(generated, k)) &&
    Object.entries(generated).every(([key, value]) => legal(owners.get(key)?.control, value)) &&
    Object.values(controls).every(c => {
      if (c.type !== 'pair' || c.lock !== 'locked') return true;
      const [a, b] = c.keys!;
      return generated[a] === generated[b];
    });
}

export function generateSeed(
  controls: DeclaredSubject['controls'], values: Record<string, unknown>,
  { override, derive, warn = () => {} }: { override?: SeedRules; derive?: SeedDerive; warn?: (message: string) => void } = {},
): SeedState | undefined {
  const entries = Object.entries(controls).filter(([, c]) => c.type === 'seed');
  if (!entries.length) return;
  if (entries.length > 1) throw Error('only one Seed is allowed');
  const [[key, config]] = entries;
  const { hasDerive, ruleVersion = override === undefined ? undefined : 1 } = config;
  const rules = override === undefined ? config.rules : override;
  if (ruleVersion === undefined && rules === undefined && hasDerive === undefined) return;
  const raw = values[key];
  if (ruleVersion !== 1 || !isSeed(raw) || (rules !== undefined && !record(rules)) ||
      (hasDerive !== undefined && hasDerive !== true) || (derive !== undefined && typeof derive !== 'function')) {
    throw Error('invalid Seed, rules, derive or algorithm version');
  }
  const seed = raw | 0;
  const owners = valueOwners(controls);
  const generated: SeedState['generated'] = Object.create(null);
  const locks = Object.values(controls).filter(c => c.type === 'pair' && c.lock === 'locked').map(c => c.keys!);
  for (const [path, rule] of Object.entries(rules ?? {})) {
    try {
      generated[path] = candidate(seed, path, owners.get(path)?.control, rule);
    } catch (error) {
      throw Error(`Seed ${key}.rules.${path}: ${error}`);
    }
  }
  for (const [a, b] of locks) {
    if (a in generated && b in generated) throw Error(`Seed rules conflict for locked Pair ${a}, ${b}`);
    if (a in generated || b in generated) generated[a] = generated[b] = generated[a] ?? generated[b];
  }
  if (derive) {
    try {
      const result = derive(seed);
      if (!record(result) || typeof result.then === 'function') {
        // Handle a rejected async function without making selection asynchronous.
        if (result && typeof result.then === 'function') void Promise.resolve(result).catch(() => {});
        throw Error('expected a synchronous record');
      }
      const patch: SeedState['generated'] = Object.create(null);
      for (const [path, value] of Object.entries(result)) {
        if (legal(owners.get(path)?.control, value)) patch[path] = value;
        else warn('invalid value or target ' + path);
      }
      for (const [a, b] of locks) {
        if (a in result && b in result && result[a] !== result[b]) {
          warn(`conflicting values for locked Pair ${a}, ${b}`);
          delete patch[a];
          delete patch[b];
        } else if (a in patch || b in patch) patch[a] = patch[b] = patch[a] ?? patch[b];
      }
      Object.assign(generated, patch);
    } catch (error) {
      warn(String(error));
    }
  }
  return { version: 1, key, seed, generated: JSON.parse(JSON.stringify(generated)),
    ...(hasDerive && !derive ? { pending: { explicitKeys: [] } } : {}) };
}
