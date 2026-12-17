import { generateSeed, validGenerated, type SeedState } from '../seed-rules';
import type { SeedRules } from '../seed';
import type { DeclaredSubject } from '../writer/protocol';
import { CommandError, isRecord, sameJson, type Json, type Subject } from './subjects';

export function provisional(file: Record<string, Json>, values: Record<string, Json>) {
  if (!isRecord(file.declared) || !isRecord(file.declared.controls)) return;
  const controls = file.declared.controls as DeclaredSubject['controls'];
  try {
    const state = generateSeed(controls, values, { override: file.seedRules as SeedRules | undefined });
    if (state) {
      for (const key of [state.key, ...Object.keys(state.generated)]) {
        if (!isRecord(file.defaults) || !Object.hasOwn(file.defaults, key) || !Object.hasOwn(values, key)) {
          throw Error(`missing value or default for ${key}`);
        }
      }
    }
    return state;
  } catch (error) {
    throw new CommandError(`Invalid Seed declaration: ${error}. Open the page to refresh it.`);
  }
}

export function currentSeed(subject: Subject): SeedState | undefined {
  const { file } = subject;
  const state = file.seedState;
  const expected = provisional(file, file.values);
  if (state === undefined) return expected;
  if (!expected || !isRecord(state) || state.version !== 1 || state.key !== expected.key || state.seed !== expected.seed ||
      !isRecord(state.generated) || !isRecord(file.declared) ||
      !validGenerated(file.declared.controls as DeclaredSubject['controls'], state.generated, expected) ||
      ((!expected.pending || state.pending !== undefined) && !sameJson(state.generated, expected.generated)) ||
      (state.pending !== undefined && (!expected.pending || !isRecord(state.pending) ||
      !Array.isArray(state.pending.explicitKeys) || !state.pending.explicitKeys.every(k => typeof k === 'string' && Object.hasOwn(file.values, k))))) {
    throw new CommandError(`Invalid Seed metadata in ${subject.key}. Open the page to refresh it.`);
  }
  return structuredClone(state) as SeedState;
}
