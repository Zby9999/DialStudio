// The paired control (Ticket #22): two side-by-side numbers adjusted in one row, such as a left and a right
// spacing, each with its own key so the component reads it directly (docs/adr/0003: flat access paths):
//
//   padding: { type: 'pair', of: { padLeft: 16, padRight: 16 }, range: [0, 64, 1], lock: 'unlocked' }
//
// gives `hero.padLeft` and `hero.padRight`. `of` names the two values and their defaults, in order; `range` is
// [min, max, step?] for both. `lock` is optional: when declared, the row gets a lock button, and the lock's state is
// itself a value, kept under the pair's own key (`hero.padding`, true while locked) so it is kept in the Subject file
// like any other value; `'locked'` or `'unlocked'` is its default. While locked the two values are equal. A pair
// without a lock has no value under its own key. The pad (two-dimensional drag, for positions) is a different control.
//
// Shared by the store, both renderers and the command line; imports nothing from either.

export type PairLock = 'locked' | 'unlocked';

export type PairConfig = {
  type: 'pair';
  /** The two values, by key, with their defaults, in the order they are drawn. */
  of: Record<string, number>;
  /** [min, max, step?], shared by both values. */
  range: [number, number, number?];
  /** Declares the lock button and its default state. Without it there is no lock. */
  lock?: PairLock;
};

/** What a paired control knows beyond a slider's range: its two value keys and its lock, if declared. */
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
export function pairPartLabel(pairLabel: string, partLabel: string): string {
  return `${pairLabel} ${partLabel}`;
}

/**
 * Keep every locked pair's two values equal after a change. `values` is changed in place; `touched` names the
 * paths the change set. The value that was set wins: the first value if both were (a command line refuses that
 * case before it gets here), and the first when the change only turned the lock on. True when it changed anything.
 */
export function enforcePairLocks(
  pairs: Iterable<{ key: string; keys: [string, string] }>,
  values: Record<string, unknown>,
  touched: ReadonlySet<string>,
): boolean {
  let changed = false;
  for (const { key, keys: [a, b] } of pairs) {
    if (values[key] !== true) continue;
    const [from, to] = touched.has(a) ? [a, b] : touched.has(b) ? [b, a] : touched.has(key) ? [a, b] : [null, null];
    if (from === null || to === null || values[to] === values[from]) continue;
    values[to] = values[from];
    changed = true;
  }
  return changed;
}
