/** A signed int32, usable as-is by deterministic random number generators. */
export type SeedConfig = { type: 'seed'; default?: number };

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
