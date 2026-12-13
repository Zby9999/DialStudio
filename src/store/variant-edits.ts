// Only the selected values travel through the Subject files. The workbench keeps this sparse
// notebook per Work for the life of its tab. Browsing untouched Seeds allocates no entries.
import type { DialValue, SubjectFile } from './DialStore';

export type Values = Record<string, DialValue>;
export type VariantEdits = Map<string, Map<string, Values>>;
export type SeedTarget = { id: string; path: string; value: number; label?: string; hint?: string };

/** The complete choice identifies a variant even when two different Subjects have Seeds. */
export function variantKey(seeds: readonly SeedTarget[]): string {
  return JSON.stringify(seeds.map(({ id, path, value }) => [id, path, value]).sort(([a], [b]) => String(a).localeCompare(String(b))));
}

export function fileSeed(id: string, file: SubjectFile): SeedTarget | undefined {
  for (const [path, control] of Object.entries(file.declared?.controls ?? {})) {
    const value = file.values[path];
    if (control?.type === 'seed' && typeof value === 'number') return { id, path, value };
  }
}

export function rememberEdits(
  book: VariantEdits, seeds: readonly SeedTarget[], subjects: Iterable<{ id: string; values: Values; defaults?: Values }>,
  same: (a: unknown, b: unknown) => boolean,
) {
  if (!seeds.length) return;
  const key = variantKey(seeds);
  const edited = new Map(book.get(key));
  for (const { id, values, defaults } of subjects) {
    const seedPath = seeds.find((seed) => seed.id === id)?.path;
    const changes = Object.entries(values).filter(([path, value]) => path !== seedPath && !same(value, defaults?.[path]));
    if (changes.length) edited.set(id, Object.fromEntries(changes));
    else edited.delete(id);
  }
  if (edited.size) book.set(key, edited);
  else book.delete(key);
}
