/** A signed int32, usable as-is by deterministic random number generators. */
export type SeedConfig = { type: 'seed'; default?: number };

export const MIN_SEED = -2147483648;
export const MAX_SEED = 2147483647;

export function isSeed(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_SEED && value <= MAX_SEED;
}

export const SEED_RANGE = `an integer from ${MIN_SEED} to ${MAX_SEED}`;
