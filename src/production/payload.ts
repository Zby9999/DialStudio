// The build side of current values in production (Ticket #20, ./values.ts): what dialstudio/vite and withDialKit
// (dialstudio/next) put in a production build. Node and browser alike: no store, no DOM.

/** The environment variable the build sets to the production payload; the bundler replaces it with the text. */
export const PRODUCTION_VALUES_ENV = 'DIALSTUDIO_VALUES';

type Values = Record<string, unknown>;
export const isRecord = (value: unknown): value is Values => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A Subject file reduced to what production needs (its values and the defaults they were reconciled against), or null when it holds no values. */
export function valuesFileOf(file: unknown): { values: Values; defaults?: Values; seedState?: Values; seedRules?: Values } | null {
  if (!isRecord(file) || !isRecord(file.values)) return null;
  return {
    values: file.values,
    ...(isRecord(file.seedState) ? { seedState: file.seedState } : {}),
    ...(isRecord(file.seedRules) ? { seedRules: file.seedRules } : {}),
    ...(isRecord(file.defaults) ? { defaults: file.defaults } : {}),
  };
}

/** The payload for a work's Subject files (compact JSON text keyed by Subject), as one JSON string. */
export function productionPayload(subjects: Record<string, string>): string {
  const out: Record<string, { values: Values; defaults?: Values; seedState?: Values; seedRules?: Values }> = {};
  for (const subject of Object.keys(subjects).sort()) {
    try {
      const file = valuesFileOf(JSON.parse(subjects[subject]));
      if (file) out[subject] = file;
    } catch {}
  }
  return JSON.stringify(out);
}
