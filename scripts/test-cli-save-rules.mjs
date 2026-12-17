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
  const other = path.join(project, 'dialstudio/works/other');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
    works: ['default', 'other'].map(id => ({ id, title: id, url: '/' })),
  }));
  fs.copyFileSync(file, path.join(other, 'backdrop.json'));
  ok('variants', 'backdrop', 'set', 'blur=11', '--work', 'other');
  refuse(original, /Work.*other/);
  console.log('Seed rule insertion, updates, removal and safe refusals passed');
} finally {
  fs.rmSync(project, { recursive: true, force: true });
}
