// Run after npm run build. Archiving and restoring a Subject from the command line (Ticket #13), on a copy of a
// fixture project (scripts/fixtures/cli-organize): `archive` and `restore` change only `structure.archived` in the
// Subject's file, never its values or the source; `list` shows archived Subjects and marks them; `set` and `get` work
// on an archived Subject as on any other.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-archive-')));
const project = path.join(scratch, 'project');
fs.cpSync(path.join(root, 'scripts/fixtures/cli-organize'), project, { recursive: true });
const works = path.join(project, 'dialstudio/works/default');
const file = (subject) => JSON.parse(fs.readFileSync(path.join(works, `${subject}.json`), 'utf8'));

function run(args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}
function ok(args) {
  const result = run(args);
  assert.equal(result.code, 0, `mallestudio ${args.join(' ')} exits 0 (stderr: ${result.err})`);
  assert.equal(result.err, '', `mallestudio ${args.join(' ')} prints nothing to stderr`);
  return result.out;
}
function fails(args, message, code = 1) {
  const before = fs.readdirSync(works).map((name) => fs.readFileSync(path.join(works, name), 'utf8'));
  const result = run(args);
  assert.equal(result.code, code, `mallestudio ${args.join(' ')} exits ${code} (stdout: ${result.out}, stderr: ${result.err})`);
  assert.equal(result.err, `error: ${message}\n`, `mallestudio ${args.join(' ')} says why`);
  assert.deepEqual(fs.readdirSync(works).map((name) => fs.readFileSync(path.join(works, name), 'utf8')), before, 'nothing written');
}

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('archive: marks the Subject archived in its file, values, defaults and Sections untouched', () => {
    const before = file('hero');
    assert.equal(ok(['archive', 'hero']), 'hero "Hero" archived\n');
    const after = file('hero');
    assert.equal(after.structure.archived, true);
    assert.deepEqual(after.values, before.values);
    assert.deepEqual(after.defaults, before.defaults);
    assert.deepEqual(after.structure.sections, before.structure.sections);
    assert.deepEqual(after.structure.controls, before.structure.controls);
    assert.equal(ok(['archive', 'hero']), 'hero "Hero" is already archived\n', 'archiving twice changes nothing');
  });

  test('list: archived Subjects are listed with their controls and marked, in text and JSON', () => {
    assert.match(ok(['list', '--brief', 'hero']), /^hero "Hero" archived\n  visible "显示" toggle/);
    const text = ok(['list']);
    assert.ok(text.includes('hero "Hero" archived\n  visible "显示" = true (default) toggle\n  section "布局"\n    size "大小" = 60'), text);
    assert.ok(text.startsWith('card "Card"\n'), `an unarchived Subject is not marked: ${text}`);
    const json = JSON.parse(ok(['list', '--json'])).subjects;
    assert.equal(json.find((s) => s.key === 'hero').archived, true);
    assert.equal(json.find((s) => s.key === 'card').archived, false);
  });

  test('set and get: work on an archived Subject as on any other', () => {
    assert.equal(ok(['set', 'hero.size', '72']), 'hero.size 60 → 72\n');
    assert.equal(file('hero').values.size, 72);
    assert.equal(file('hero').structure.archived, true, 'set leaves it archived');
    assert.equal(ok(['get', 'hero.size']), 'hero.size = 72 (default 40)\n');
  });

  test('restore: takes the mark off, values as they were', () => {
    const before = file('hero');
    assert.equal(ok(['restore', 'hero']), 'hero "Hero" restored\n');
    const after = file('hero');
    assert.equal('archived' in after.structure, false);
    assert.deepEqual(after.values, before.values);
    assert.ok(ok(['list']).includes('hero "Hero"\n'), 'no longer marked');
    assert.equal(ok(['restore', 'hero']), 'hero "Hero" is not archived\n', 'restoring twice changes nothing');
  });

  test('archive and restore take several Subjects; --json reports each', () => {
    const out = JSON.parse(ok(['archive', 'hero', 'card', '--json']));
    assert.deepEqual(out, [{ subject: 'hero', archived: true, changed: true }, { subject: 'card', archived: true, changed: true }]);
    assert.equal(ok(['restore', 'hero', 'card']), 'hero "Hero" restored\ncard "Card" restored\n');
  });

  test('refusals: no Subject, an unknown Subject, a control path', () => {
    fails(['archive'], 'usage: mallestudio archive <subject>...', 2);
    fails(['restore', 'nope'], run(['get', 'nope']).err.replace(/^error: /, '').trimEnd());
    fails(['archive', 'hero.size'], 'archive takes Subjects, not controls: mallestudio archive hero', 2);
  });

  console.log(`mallestudio archive/restore: ${passed} checks passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
