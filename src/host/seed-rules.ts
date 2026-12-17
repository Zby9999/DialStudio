import fs from 'node:fs';
import path from 'node:path';
import { sameRules, seedRuleEdit, type SeedRuleEdit } from '../seed';
import { generateSeed } from '../seed-rules';
import type { ApplyEdit } from '../source/types';
import { loadStudio, workDirectory } from '../studio/manifest';
import { DEFAULT_WORK, FILE_KEY, MAX_SUBJECT_FILE } from '../writer/protocol';

function readSubject(root: string, id: string, subject: string) {
  const file = path.join(workDirectory(root, id), subject + '.json');
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.size > MAX_SUBJECT_FILE) throw Error('cannot check Seed rules in Work ' + id);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function checkSettled(root: string, work: unknown, subject?: string) {
  if (!subject || !FILE_KEY.test(subject)) return;
  const file = readSubject(root, typeof work === 'string' ? work : DEFAULT_WORK, subject);
  if (file?.seedState?.pending) throw Error('Seed derive pending. Open the page to finish calculation before Save.');
  return file;
}

// A Subject key identifies one declaration across the Studio. Saving a
// different range must not silently change another Work's exploration.
export function checkRuleEdit(root: string, work: unknown, subject: string | undefined, edit: ApplyEdit): SeedRuleEdit {
  if (!subject || !FILE_KEY.test(subject)) throw Error('expected a Subject key for Seed rules');
  const selected = work ?? DEFAULT_WORK;
  const key = /^([^.]+)\.rules$/.exec(edit.path)?.[1];
  if (!key) throw Error('invalid Seed rule path');
  const file = checkSettled(root, selected, subject);
  const seed = file?.declared?.controls?.[key];
  const rules = seedRuleEdit(key, seed?.rules, file?.seedRules);
  if (!rules || seed?.type !== 'seed' || !sameRules(rules.expected, edit.expected) || !sameRules(rules.value, edit.value)) {
    throw Error('the Subject Seed rules changed on disk. Refresh the page before saving.');
  }
  generateSeed(file.declared.controls, file.values, { override: file.seedRules });
  for (const { id } of loadStudio(root).works) {
    if (id === selected) continue;
    const other = readSubject(root, id, subject);
    if (!other) continue;
    const declaration = other.declared?.controls?.[key];
    if (declaration?.type !== 'seed' || !sameRules(other.seedRules ?? declaration.rules ?? {}, edit.value)) {
      throw Error('conflicting Seed rules in Work ' + id + ' for ' + subject);
    }
  }
  return rules;
}
