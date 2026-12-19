// Run after npm run build. Retired values on the command line (issue #74), on a copy of scripts/fixtures/cli-save
// whose card Subject had its size and its padding pair removed from the code: the page moved their tuned values to
// `retired` in the file. `list` and `get` show them, `set` on one says where it went, `mallestudio discard` deletes
// them by Subject or by key (and nothing else does), and `mallestudio save` never writes them into the source.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const fixture = path.join(root, 'scripts/fixtures/cli-save');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-retired-')));
let project;
const works = () => path.join(project, 'dialstudio/works/default');
const cardPath = () => path.join(works(), 'card.json');
const card = () => JSON.parse(fs.readFileSync(cardPath(), 'utf8'));

const slider = (min, max, step) => ({ type: 'slider', min, max, step });
const retired = {
  size: { value: 70, default: 40, control: slider(0, 100, 1) },
  padding: { value: true, default: false, control: { type: 'pair', keys: ['padLeft', 'padRight'], ranges: [[0, 64, 1], [0, 64, 1]], lock: 'unlocked' } },
  padLeft: { value: 20, default: 16, control: slider(0, 64, 1), pair: 'padding' },
  padRight: { value: 20, default: 24, control: slider(0, 64, 1), pair: 'padding' },
};

/** A fresh copy of the fixture, card's file as the page writes it once size and padding left the code. */
function fresh() {
  project = fs.mkdtempSync(path.join(scratch, 'project-'));
  fs.cpSync(fixture, project, { recursive: true });
  const file = card();
  for (const key of Object.keys(retired)) {
    delete file.values[key];
    delete file.defaults[key];
    delete file.declared.controls[key];
  }
  file.retired = retired;
  fs.writeFileSync(cardPath(), JSON.stringify(file, null, 2) + '\n');
}
function run(args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}
function ok(args) {
  const result = run(args);
  assert.equal(result.code, 0, `mallestudio ${args.join(' ')} exits 0 (stdout: ${result.out}, stderr: ${result.err})`);
  assert.equal(result.err, '', `mallestudio ${args.join(' ')} prints nothing to stderr`);
  return result.out;
}
function fails(args, message, code = 1) {
  const before = fs.readFileSync(cardPath(), 'utf8');
  const result = run(args);
  assert.equal(result.code, code, `mallestudio ${args.join(' ')} exits ${code} (stdout: ${result.out}, stderr: ${result.err})`);
  assert.equal(result.err, `error: ${message}\n`);
  assert.equal(fs.readFileSync(cardPath(), 'utf8'), before, 'nothing written');
}

let passed = 0;
function test(name, body) {
  fresh();
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

const retiredLines = [
  '  retired size "大小" = 70 (default 40) slider 0..100 step 1',
  '  retired padding "内边距" = locked (default unlocked) pair padLeft, padRight 0..64 step 1, lock',
  '  retired padLeft "左边距" = 20 (default 16) slider 0..64 step 1, value of padding',
  '  retired padRight "右边距" = 20 (default 24) slider 0..64 step 1, value of padding',
].join('\n') + '\n';

try {
  test('list and get show each Subject\'s retired values after its controls, in text and JSON', () => {
    const brief = ok(['list', '--brief', 'card']);
    assert.match(brief, /ink "墨色" color tokens --brand\|--ink\n  retired size "大小" slider/);
    assert.match(brief, /retired padLeft "左边距" slider, value of padding/);
    const text = ok(['list']);
    assert.ok(text.includes(`    ink "墨色" = "#00ff00" (default "#222222") color tokens --brand|--ink\n${retiredLines}dynamic "Dynamic"\n`), text);
    assert.ok(!text.includes('retired size "大小" = 70 (default 40) slider 0..100 step 1\n  visible'), 'not among the controls');
    assert.ok(ok(['get', 'card']).endsWith(retiredLines));
    assert.equal(ok(['list', 'padLeft']), `card "Card"\n  retired padLeft "左边距" = 20 (default 16) slider 0..64 step 1, value of padding\n`, 'a filter finds retired values by key or label');
    const json = JSON.parse(ok(['list', '--json'])).subjects.find((subject) => subject.key === 'card');
    assert.deepEqual(json.retired, [
      { key: 'size', path: 'card.size', label: '大小', value: 70, default: 40, type: 'slider', min: 0, max: 100, step: 1 },
      { key: 'padding', path: 'card.padding', label: '内边距', value: true, default: false, type: 'pair', keys: ['padLeft', 'padRight'], ranges: [[0, 64, 1], [0, 64, 1]], lock: 'unlocked' },
      { key: 'padLeft', path: 'card.padLeft', label: '左边距', value: 20, default: 16, type: 'slider', min: 0, max: 64, step: 1, pair: 'padding' },
      { key: 'padRight', path: 'card.padRight', label: '右边距', value: 20, default: 24, type: 'slider', min: 0, max: 64, step: 1, pair: 'padding' },
    ]);
    assert.ok(!json.controls.some((control) => control.key === 'size'));
    assert.equal(JSON.parse(ok(['list', '--json'])).subjects.find((subject) => subject.key === 'hero').retired, undefined, 'none: no field');
  });

  test('set on a retired value says it is retired and how to clear it', () => {
    fails(['set', 'card.size', '50'], 'card.size is retired: its control is no longer in the code. It comes back when the code declares it again; mallestudio discard card.size deletes it');
  });

  test('discard by key deletes that retired value only, and says so', () => {
    const before = card();
    assert.equal(ok(['discard', 'card.size']), 'card.size discarded (was 70)\n');
    const after = card();
    assert.deepEqual(Object.keys(after.retired), ['padding', 'padLeft', 'padRight']);
    assert.deepEqual({ ...after, retired: before.retired }, before, 'nothing else in the file changes');
  });

  test('discard by Subject deletes all its retired values; a Subject without any is said to have none', () => {
    assert.equal(ok(['discard', 'card', 'hero']), 'card.size discarded (was 70)\ncard.padding discarded (was locked)\ncard.padLeft discarded (was 20)\ncard.padRight discarded (was 20)\nhero has no retired values\n');
    assert.equal('retired' in card(), false, 'the block goes when it is empty');
    assert.equal(ok(['discard', 'card']), 'card has no retired values\n');
  });

  test('discard --json reports what it deleted', () => {
    assert.deepEqual(JSON.parse(ok(['discard', 'card.padLeft', '--json'])), [{ path: 'card.padLeft', value: 20 }]);
  });

  test('discard refuses a key that is not retired, and needs a name; nothing is written', () => {
    fails(['discard', 'card.visible'], 'card.visible is not retired; retired in card: size, padding, padLeft, padRight');
    fails(['discard', 'card.sise'], 'card.sise is not retired; did you mean card.size?');
    fails(['discard'], 'usage: mallestudio discard <subject>|<subject.control>...', 2);
    fails(['discard', 'card.size', 'card.nope'], 'card.nope is not retired; retired in card: size, padding, padLeft, padRight');
  });

  test('add of a retired key with a compatible type takes the retired value back; of another type it stays retired', () => {
    const file = card();
    file.retired.depth = { value: 9, default: 3, control: slider(0, 20, 1) };
    file.retired.note = { value: 'hi', default: '', control: { type: 'text' } };
    fs.writeFileSync(cardPath(), JSON.stringify(file, null, 2) + '\n');
    assert.ok(ok(['add', 'card.depth', 'slider', '5', '0', '20', '--label', '深度']).endsWith('back from retired: card.depth = 9\n'));
    let after = card();
    assert.deepEqual([after.values.depth, after.defaults.depth, 'depth' in after.retired], [9, 3, false], 'the tuned value with the default it was tuned from; the page reconciles it against 5');
    assert.ok(!ok(['add', 'card.note', 'slider', '1', '0', '4', '--label', '备注']).includes('back from retired'));
    after = card();
    assert.deepEqual([after.values.note, after.retired.note.value], [1, 'hi']);
  });

  test('save writes only declared values into the source: retired ones stay retired', () => {
    const source = fs.readFileSync(path.join(project, 'src/Card.tsx'), 'utf8');
    run(['save', 'card']);
    const saved = fs.readFileSync(path.join(project, 'src/Card.tsx'), 'utf8');
    assert.notEqual(saved, source, 'the declared values were saved');
    assert.ok(saved.includes('size: [40'), `size keeps its default in the source: ${saved.match(/size:[^\n]*/)?.[0]}`);
    assert.deepEqual(card().retired, retired, 'and its retired value stays in the file');
  });

  console.log(`CLI retired values: ${passed} tests passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
