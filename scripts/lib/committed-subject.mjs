// A Subject file as the tests see it (#93). The `values` in showcase/dialstudio/works/ are what the user tuned,
// often not yet committed; a test that read them would pass or fail with the user's tuning. So a test takes the
// structure from the working tree (a control added on a branch is tested) and the values from the last commit.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The Subject file at `file`, inside the git checkout `checkout`: `structure`, `declared` and `defaults` as in the
 * working tree; `values` and `retired` as last committed. A value is kept only for a control the working tree
 * still has; a control with no committed value, or a Subject never committed, is at its default. Only reads.
 */
export function committedSubject(file, checkout) {
  const working = JSON.parse(fs.readFileSync(file, 'utf8'));
  const relative = path.relative(checkout, file).split(path.sep).join('/');
  const shown = spawnSync('git', ['show', `HEAD:./${relative}`], { cwd: checkout, encoding: 'utf8' });
  if (shown.status !== 0 && !/does not exist|exists on disk, but not in/.test(shown.stderr)) {
    throw new Error(`git show HEAD:./${relative} failed: ${shown.stderr || shown.error}`);
  }
  const committed = shown.status === 0 ? JSON.parse(shown.stdout) : {};
  const values = { ...working.defaults };
  for (const key of Object.keys(values)) if (committed.values && key in committed.values) values[key] = committed.values[key];
  const { retired: _tuned, ...rest } = working;
  return { ...rest, values, ...(committed.retired ? { retired: committed.retired } : {}) };
}

/** A Subject file as written to disk. */
export const subjectText = (file) => JSON.stringify(file, null, 2) + '\n';
