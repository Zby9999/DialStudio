// Retired values (issue #74): a tuned value whose control left the code is kept under `retired` in the Subject's file
// (RetiredValue in src/writer/protocol.ts) instead of being dropped, and comes back when the code declares a control
// of that key and type again. The store applies these rules wherever new code meets kept values: a page opened after
// the edit, a hot update, a file changed elsewhere. Reconciling what comes back (Ticket #6) is the store's.
import type { DeclaredControl, DeclaredSubject, RetiredValue } from '../writer/protocol';

export type Retired = Record<string, RetiredValue>;

/** The control a value key belongs to, as `retired` records it. */
export type ValueOwner = { control: DeclaredControl; pair?: string };

/**
 * Each value key of a declaration with its control: a pair's two values are sliders over their own ranges, naming
 * the pair; the pair's own key holds its lock (when it declares one).
 */
export function valueOwners(declared: DeclaredSubject['controls'] | undefined): Map<string, ValueOwner> {
  const owners = new Map<string, ValueOwner>();
  for (const [key, control] of Object.entries(declared ?? {})) {
    owners.set(key, { control });
    if (control.type !== 'pair' || !Array.isArray(control.keys)) continue;
    control.keys.forEach((member, i) => {
      const [min, max, step] = control.ranges?.[i] ?? [];
      owners.set(member, { control: { type: 'slider', min, max, step }, pair: key });
    });
  }
  return owners;
}

export type Kept<V> = { values: Record<string, V>; defaults: Record<string, V> };

/**
 * A Subject's kept values as they meet a new declaration (`nextDefaults`, and the control type of each value key
 * `typeOf` gives). A key no longer declared leaves `values`; if it was tuned (its value differs from its default) it
 * goes to `retired` with what `owners` says its control was. A key declared again that `values` lacks takes its retired
 * value back, with its default, when the type is the same, and leaves `retired`; of another type it stays there.
 * `restored` lists the keys that came back. Nothing here reconciles: the caller does, as with any kept value.
 */
export function retireAndRestore<V>(
  kept: Kept<V>,
  owners: Map<string, ValueOwner>,
  retired: Retired,
  nextDefaults: Record<string, unknown>,
  typeOf: (key: string) => string | undefined,
  same: (a: unknown, b: unknown) => boolean,
): Kept<V> & { retired: Retired; restored: string[] } {
  const values: Record<string, V> = {};
  const defaults: Record<string, V> = { ...kept.defaults };
  const nextRetired: Retired = { ...retired };
  for (const [key, value] of Object.entries(kept.values)) {
    if (key in nextDefaults) {
      values[key] = value;
      continue;
    }
    const tuned = !(key in kept.defaults) || !same(value, kept.defaults[key]);
    if (!tuned) continue;
    const owner = owners.get(key);
    nextRetired[key] = {
      value,
      ...(key in kept.defaults ? { default: kept.defaults[key] } : {}),
      ...(owner ? { control: owner.control } : {}),
      ...(owner?.pair ? { pair: owner.pair } : {}),
    };
  }
  const restored: string[] = [];
  for (const [key, entry] of Object.entries(nextRetired)) {
    if (!(key in nextDefaults) || key in values) continue;
    if (!comesBackAs(entry, typeOf(key), nextDefaults[key])) continue;
    values[key] = entry.value as V;
    if ('default' in entry) defaults[key] = entry.default as V;
    else delete defaults[key];
    delete nextRetired[key];
    restored.push(key);
  }
  return { values, defaults, retired: nextRetired, restored };
}

/**
 * Whether a retired value comes back as a control of `type` whose default is `nextDefault`: its control had that type
 * (a pair's value is a slider), or, retired without its declaration (a file from before `declared`), the value is the
 * same kind of data as the new default.
 */
export function comesBackAs(entry: RetiredValue, type: string | undefined, nextDefault: unknown): boolean {
  if (entry.control) return entry.control.type === type;
  const kind = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
  return kind(entry.value) === kind(nextDefault);
}

/** `retired` as a file holds it, or nothing when it is not an object of entries. */
export function parseRetired(value: unknown): Retired {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const retired: Retired = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'object' && entry !== null && !Array.isArray(entry) && 'value' in entry) retired[key] = entry as RetiredValue;
  }
  return retired;
}
