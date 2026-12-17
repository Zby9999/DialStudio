import fs from 'node:fs';
import path from 'node:path';
import { sameRules } from '../seed';
import { generateSeed } from '../seed-rules';
import type { ApplyEdit } from '../source/types';
import { loadStudio, workDirectory } from '../studio/manifest';
import { DEFAULT_WORK, FILE_KEY, MAX_SUBJECT_FILE } from '../writer/protocol';

// A Subject key identifies one declaration across the Studio. Saving a
// different range must not silently change another Work's exploration.
export function checkRuleEdit(root: string, work: unknown, subject: string | undefined, edit: ApplyEdit): void {
  if (!subject || !FILE_KEY.test(subject)) throw Error('expected a Subject key for Seed rules');
  const selected = work ?? DEFAULT_WORK;
  if (typeof selected !== 'string') throw Error('invalid Work');
  const key = edit.path.split('.')[0];
  const read = (id: string) => {
    const file = path.join(workDirectory(root, id), subject + '.json');
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return;
    if (!stat.isFile() || stat.size > MAX_SUBJECT_FILE) throw Error('cannot check Seed rules in Work ' + id);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  };
  const file = read(selected);
  const seed = file?.declared?.controls?.[key];
  if (file?.seedState?.pending) throw Error('Seed derive pending. Open the page to finish calculation before Save.');
  if (seed?.type !== 'seed' || !sameRules(seed.rules ?? {}, edit.expected) || !sameRules(file.seedRules, edit.value)) {
    throw Error('the Subject Seed rules changed on disk. Refresh the page before saving.');
  }
  generateSeed(file.declared.controls, file.values, { override: file.seedRules });
  for (const { id } of loadStudio(root).works) {
    if (id === selected) continue;
    const other = read(id);
    if (!other) continue;
    const declaration = other.declared?.controls?.[key];
    if (declaration?.type !== 'seed' || !sameRules(other.seedRules ?? declaration.rules ?? {}, edit.value)) {
      throw Error('conflicting Seed rules in Work ' + id + ' for ' + subject);
    }
  }
}
