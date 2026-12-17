// The built CLI owns the entire round trip, including the initial plain Seed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const project = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-save-rules-'));
const cli = path.resolve(import.meta.dirname, '../dist/writer/cli.js');
const file = path.join(project, 'dialstudio/works/default/backdrop.json');
const module = path.join(project, 'src/scene.js');
const read = () => JSON.parse(fs.readFileSync(file));
const source = () => fs.readFileSync(module, 'utf8');
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8' });
function ok(...args) {
  const result = run(...args);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout;
}

try {
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/cli-add'), project, { recursive: true });
  ok('add', 'backdrop.pattern', 'seed', '7', '--label', '图案');
  const original = source();
  ok('variants', 'backdrop', 'set', 'blur=9');
  assert.equal(source(), original);
  const [report] = JSON.parse(ok('save', 'backdrop', '--json'));
  assert.deepEqual(report.saved.map(entry => entry.path), ['backdrop.pattern.rules']);
  assert.equal(source(), original.replace('default: 7', 'default: 7, rules: { blur: { oneOf: [9] } }'));
  assert.deepEqual(read().declared.controls.pattern, { type: 'seed', rules: { blur: { oneOf: [9] } }, ruleVersion: 1 });
  assert.equal(read().seedRules, undefined);
  assert.equal(read().defaults.blur, 4);
  assert.equal(read().values.blur, 9);
  assert.match(ok('save', '--all'), /nothing to save/);
  ok('variants', 'backdrop', 'set', 'blur=12');
  assert.match(ok('save', '--all'), /backdrop.pattern.rules/);
  assert.match(source(), /oneOf: \[12\]/);
  assert.deepEqual(read().declared.controls.pattern.rules, { blur: { oneOf: [12] } });
  ok('variants', 'backdrop', 'set', '--replace', '--rules', '{}');
  assert.match(ok('save', 'backdrop'), /backdrop.pattern.rules/);
  assert.equal(source(), original);
  assert.deepEqual(read().declared.controls.pattern, { type: 'seed' });
  assert.equal(read().seedRules, undefined);
  assert.equal(read().seedState, undefined);
  assert.match(ok('save', '--all'), /nothing to save/);
  // Removing a commented property must not consume the comma inside a comment.
  ok('variants', 'backdrop', 'set', 'blur=10');
  ok('save', 'backdrop');
  fs.writeFileSync(module, source().replace('default: 7, rules: { blur: { oneOf: [10] } }',
    'rules: { blur: { oneOf: [10] } } /* keep, please */, default: 7'));
  ok('variants', 'backdrop', 'drop', 'blur');
  ok('save', 'backdrop');
  assert.equal(source(), original.replace('default: 7', '/* keep, please */ default: 7'));
  ok('variants', 'backdrop', 'set', 'blur=10');
  const seed = "{ type: 'seed', default: 7 }";
  function refuse(text, reason) {
    fs.writeFileSync(module, text);
    const before = read();
    const result = run('save', 'backdrop');
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /not saved: backdrop.pattern.rules/);
    assert.match(result.stdout, reason);
    assert.equal(source(), text);
    assert.deepEqual(read(), before);
  }
  refuse(original.replace(seed, 'makeSeed()'), /dynamic/);
  refuse('const shared = ' + seed + '; console.log(shared);\n' + original.replace(seed, 'shared'), /also read|shared/);
  refuse(original.replace(seed, "{ type: 'seed', rules: { blur: true } }"), /rules changed/);
  refuse(original.replace(seed, "{ ...base, type: 'seed' }"), /spread/);
  refuse(original.replace('blur: [4, 0, 20]', 'other: [4, 0, 20]'), /blur/);
  refuse(original.replace('blur: [4, 0, 20]', 'blur: [4, 0, 5]'), /blur/);
  refuse(original.replace('blur: [4, 0, 20]', "blur: { type: 'action' }"), /blur/);
  const other = path.join(project, 'dialstudio/works/other');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
    works: ['default', 'other'].map(id => ({ id, title: id, url: '/' })),
  }));
  fs.copyFileSync(file, path.join(other, 'backdrop.json'));
  ok('variants', 'backdrop', 'set', 'blur=11', '--work', 'other');
  refuse(original, /Work.*other/);
  ok('variants', 'backdrop', 'set', 'blur=10', '--work', 'other');
  const sibling = path.join(other, 'backdrop.json');
  const untouched = fs.readFileSync(sibling, 'utf8');
  ok('save', 'backdrop');
  assert.equal(fs.readFileSync(sibling, 'utf8'), untouched);
  const sharedSource = source();
  ok('save', 'backdrop', '--work', 'other');
  assert.equal(source(), sharedSource);
  assert.equal(JSON.parse(fs.readFileSync(sibling)).seedRules, undefined);
  assert.match(ok('save', 'backdrop', '--work', 'other'), /nothing to save/);
  // Switch back to a single Work for edits that change the shared range.
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
    works: [{ id: 'default', title: 'default', url: '/' }],
  }));
  fs.writeFileSync(module, original.replace(seed, "{ rules: { blur: { oneOf: [10] } } /* first\nsecond */, type: 'seed', default: 7 }"));
  ok('variants', 'backdrop', 'drop', 'blur');
  ok('save', 'backdrop');
  assert.equal(source(), original.replace(seed, "{ /* first\nsecond */ type: 'seed', default: 7 }"));
  ok('add', 'backdrop.padding', 'pair', 'left=4', 'right=4', '0', '64', '--label', '间距', '--names', '左,右', '--lock');
  ok('variants', 'backdrop', 'set', 'left=10', 'right=10');
  const unlocked = source();
  refuse(unlocked.replace("lock: 'unlocked'", "lock: 'locked'"), /locked Pair/);
  fs.writeFileSync(module, unlocked);
  ok('save', 'backdrop');
  const annotated = source().replace('left: { oneOf: [10] }, right: { oneOf: [10] }',
    'left: { oneOf: [10] },\n    // Right margin\n    right: { oneOf: [10] }');
  assert.match(annotated, /Right margin/);
  fs.writeFileSync(module, annotated);
  ok('variants', 'backdrop', 'drop', 'left');
  ok('save', 'backdrop');
  assert.match(source(), /\n    \/\/ Right margin\n    right: \{ oneOf: \[10\] \}/);
  // The selection, rule map and genuine tuning are separate edits.
  ok('variants', 'backdrop', 'set', 'blur=6');
  ok('set', 'backdrop.pattern', '-1', 'backdrop.blur', '8');
  const [mixed] = JSON.parse(ok('save', 'backdrop', '--json'));
  assert.deepEqual(mixed.saved.map(e => e.path).sort(), ['backdrop.blur', 'backdrop.pattern', 'backdrop.pattern.rules']);
  assert.match(source(), /default: -1/);
  assert.match(source(), /blur: \[8, 0, 20\]/);
  assert.match(source(), /blur: \{ oneOf: \[6\]/);
  assert.deepEqual(read().seedState.generated, { right: 10, blur: 6 });
  assert.equal(read().defaults['pattern.rules'], undefined);
  assert.match(ok('save', 'backdrop'), /nothing to save/);
  console.log('Seed rule insertion, updates, removal and safe refusals passed');
} finally {
  fs.rmSync(project, { recursive: true, force: true });
}
