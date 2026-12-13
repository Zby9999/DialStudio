// The paired control (Ticket #22): two side-by-side numbers adjusted in one row, such as a left and a right
// spacing, each with its own key so the component reads it directly (docs/adr/0003: flat access paths):
//
//   padding: { type: 'pair', of: { padLeft: 16, padRight: 16 }, range: [0, 64, 1], lock: 'unlocked' }
//   position: { type: 'pair', of: { x: [0, -100, 100], y: [0, -50, 50, 1] } }
//
// gives `hero.padLeft` and `hero.padRight`, or `hero.x` and `hero.y`. `of` names the two values, in order, each with
// its default, using the pair's shared `range` ([min, max, step?]), or with a range of its own written like a slider
// (`[default, min, max, step?]`), so a position's X and Y can each have theirs. `lock` is optional: when declared, the
// row gets a lock button, and the lock's state is itself a value, kept under the pair's own key (`hero.padding`, true
// while locked) so it is kept in the Subject file like any other value; `'locked'` or `'unlocked'` is its default. While locked the two values are equal, so a pair with
// a lock has one range for both. A pair without a lock has no value under its own key. It replaces the pad, the
// two-dimensional drag inherited from DialKit, for positions too (the pad was removed in #56).
//
// Shared by the store, both renderers and the command line; imports nothing from either.

export type PairLock = 'locked' | 'unlocked';

/**
 * The axis the removed XY pad (#56) gave a value it declared no range for, `[default, min, max, step]`: what the
 * errors that refuse a pad write into the pair they suggest.
 */
export const REMOVED_PAD_AXIS: readonly [number, number, number, number] = [0, -1, 1, 0.01];

export type PairConfig = {
  type: 'pair';
  /** The two values, by key, in the order they are drawn: a default (in `range`), or `[default, min, max, step?]`. */
  of: Record<string, number | [number, number, number, number?]>;
  /** [min, max, step?] for the values given as a number. */
  range?: [number, number, number?];
  /** Declares the lock button and its default state. Without it there is no lock. */
  lock?: PairLock;
};

/** How a lock's state (the pair's own value, true while locked) is declared: its starting state. */
export function lockState(locked: unknown): PairLock {
  return locked === true ? 'locked' : 'unlocked';
}

/** A paired control's two value keys, in order, and its lock, if declared. */
export type PairMeta = { keys: [string, string]; lock?: PairLock };

export function isPairConfigValue(value: unknown): value is PairConfig {
  return typeof value === 'object' && value !== null && (value as { type?: unknown }).type === 'pair';
}

/** The two value keys of a pair, in order; the declaration check makes sure there are exactly two. */
export function pairKeys(config: PairConfig): [string, string] {
  const keys = Object.keys(config.of ?? {});
  return [keys[0] ?? '', keys[1] ?? ''];
}

/** The lock button's accessible name. */
export function lockButtonLabel(label: string): string {
  return `Lock ${label}`;
}

/** A value's accessible name: the pair's label and the value's own. */
export function pairValueLabel(pairLabel: string, partLabel: string): string {
  return `${pairLabel} ${partLabel}`;
}

/** Check the declaration Save would leave behind after omitting generated members. */
export function lockedPairProblem(keys: string[], next: unknown[], rules?: object): string | undefined {
  if (keys.length !== 2 || typeof next[0] !== 'number' || !Number.isFinite(next[0]) || next[0] !== next[1]) {
    return 'a locked Pair must have equal declared defaults';
  }
  if (rules && keys.every(key => Object.prototype.hasOwnProperty.call(rules, key))) {
    return 'a locked Pair can have a Seed rule for only one member';
  }
}

/** A pair with a lock: the key its lock's state is kept under, and its two value keys. */
export type LockedPair = { lockKey: string; valueKeys: [string, string] };

/**
 * Keep every locked pair's two values equal after a change. `values` is changed in place; `touched` names the
 * paths the change set. The value that was set wins: the first value if both were (a command line refuses that
 * case before it gets here), and the first when the change only turned the lock on. True when it changed anything.
 */
export function enforcePairLocks(
  pairs: Iterable<LockedPair>,
  values: Record<string, unknown>,
  touched: ReadonlySet<string>,
): boolean {
  let changed = false;
  for (const { lockKey, valueKeys: [a, b] } of pairs) {
    if (values[lockKey] !== true) continue;
    const [from, to] = touched.has(a) ? [a, b] : touched.has(b) ? [b, a] : touched.has(lockKey) ? [a, b] : [null, null];
    if (from === null || to === null || values[to] === values[from]) continue;
    values[to] = values[from];
    changed = true;
  }
  return changed;
}
