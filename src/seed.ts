import type { TransitionConfig } from './transition-config';

/** A signed int32, usable as-is by deterministic random number generators. */
export type SeedConfig = { type: 'seed'; default?: number; rules?: SeedRules; derive?: SeedDerive };
export type SeedRuleValue = number | boolean | string | TransitionConfig;
export type SeedRule = true
  | { min?: number; max?: number; step?: number; exclude?: readonly number[] }
  | { oneOf: readonly SeedRuleValue[]; exclude?: readonly SeedRuleValue[] }
  | { exclude: readonly SeedRuleValue[] };
export type SeedRules = Readonly<Record<string, SeedRule>>;
export type SeedDerive = (seed: number) => Readonly<Record<string, SeedRuleValue>>;

type Target<T> = T extends number | readonly number[] ? number
  : T extends boolean ? boolean
  : T extends string | { type: 'color' | 'text' | 'select' } ? string
  : T extends { type: 'image'; options: readonly unknown[] } ? string
  : T extends TransitionConfig ? TransitionConfig : never;
export type SeedPatch<T> = {
  [K in keyof T as Target<T[K]> extends never ? never : K]?: Target<T[K]>;
} & {
  [K in keyof T as T[K] extends { type: 'pair'; of: infer P } ? keyof P : never]?: number;
};
type Choices<V> = { oneOf: readonly V[]; exclude?: readonly V[] };
type RuleFor<V, C> = [V] extends [number]
  ? true | Choices<number> | { min?: number; max?: number; step?: number; exclude?: readonly number[] }
  : [C] extends [boolean | { type: 'select' | 'image' }]
    ? true | Choices<V> | { exclude: readonly V[] }
    : Choices<V>;
export type SeedRulesFor<T> = {
  [K in keyof SeedPatch<T>]?: RuleFor<NonNullable<SeedPatch<T>[K]>, K extends keyof T ? T[K] : never>;
};

export const MIN_SEED = -2147483648;
export const MAX_SEED = 2147483647;

export function isSeed(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_SEED && value <= MAX_SEED;
}

export const SEED_RANGE = `an integer from ${MIN_SEED} to ${MAX_SEED}`;

/** Legacy files may have defaults without a declaration. Every non-Seed
 * value still needs a starting point before a Work can switch safely. */
export function missingVariantDefault(id: string, values: object, defaults: unknown, seed?: string): string | undefined {
  const key = Object.keys(values).find(key => key !== seed && (
    !defaults || typeof defaults !== 'object' || Array.isArray(defaults) || !Object.prototype.hasOwnProperty.call(defaults, key)
  ));
  if (key !== undefined) return `${id}.${key} has no default. Open the page to refresh its declaration before switching Seeds.`;
}

/** Save promotes a selected Seed and only genuine changes to source defaults. */
export function saveable<T>(seed: boolean, value: T, declared: T, effective: T, same: (a: T, b: T) => boolean): boolean {
  return !same(value, declared) && (seed || !same(value, effective));
}

/** A rule map is one edit, independent of the selected Seed value. */
export function seedRuleEdit(key: string, source: SeedRules | undefined, override: SeedRules | undefined) {
  if (override === undefined) return;
  const expected = source ?? {};
  if (sameRules(expected, override)) return;
  return { key, path: key + '.rules', control: { type: 'seedRules' }, expected, value: override } as const;
}

/** Object order is immaterial. Candidate order is part of the sampling algorithm. */
export function sameRules(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  return Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([key, value]) =>
    Object.prototype.hasOwnProperty.call(b, key) && sameRules(value, (b as Record<string, unknown>)[key]));
}

export type SeedRuleEdit = NonNullable<ReturnType<typeof seedRuleEdit>>;

/** Rule paths are report entries only. Never add one to the value defaults. */
export function savedEdits(paths: string[], edit?: SeedRuleEdit) {
  return {
    values: paths.filter(path => path !== edit?.path),
    rules: edit && paths.includes(edit.path) ? edit : undefined,
  };
}
