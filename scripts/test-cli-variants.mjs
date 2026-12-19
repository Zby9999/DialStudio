// Exercise the built command against a Subject created by mallestudio add.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'variants-cli-'));
const file = path.join(project, 'dialstudio/works/default/backdrop.json');
const read = () => JSON.parse(fs.readFileSync(file));
function run(...args) {
  return spawnSync(process.execPath, [path.join(root, 'dist/writer/cli.js'), ...args], { cwd: project, encoding: 'utf8' });
}
function ok(...args) {
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
const variants = (...args) => JSON.parse(ok('variants', 'backdrop', ...args, '--json'));
try {
  fs.cpSync(path.join(root, 'scripts/fixtures/cli-add'), project, { recursive: true });
  assert.match(run('variants', 'backdrop').stderr, /mallestudio add/);
  ok('add', 'backdrop.mode', 'select', 'day', 'night', '--label', '模式');
  ok('add', 'backdrop.padding', 'pair', 'left=4', 'right=4', '0', '64', '--label', '间距', '--names', '左,右', '--locked');
  // A plain Seed has no version or rule metadata until it gets an override.
  ok('copy', 'backdrop', 'plain', '--label', 'Plain');
  ok('add', 'plain.size', 'slider', '10', '0', '99', '1', '--label', '尺寸');
  ok('add', 'plain.pattern', 'seed', '7', '--label', '图案');
  ok('variants', 'plain', 'set', 'size=20..44/2');
  const sampled = JSON.parse(ok('variants', 'plain', '--sample', '7,-1', '--json'));
  assert.deepEqual(sampled.samples, [{ seed: 7, generated: { size: 38 } }, { seed: -1, generated: { size: 24 } }]);
  ok('set', 'plain.pattern', '8');
  assert.equal(JSON.parse(ok('get', 'plain.size', '--json'))[0].value, 32);
  ok('variants', 'plain', 'clear');
  const [plain] = JSON.parse(ok('get', 'plain', '--json'));
  assert.equal(plain.seedState, undefined);
  assert.equal(plain.controls.find(c => c.key === 'size').value, 10);
  assert.equal(plain.controls.find(c => c.key === 'pattern').value, 8);
  const sourceRules = { blur: { oneOf: [9] } };
  ok('add', 'backdrop.pattern', 'seed', '7', '--label', '图案', '--rules', JSON.stringify(sourceRules));
  const before = fs.readFileSync(file, 'utf8');
  const info = variants('--sample', '7,-1');
  assert.deepEqual([info.seedKey, info.source, info.sourceRules, info.effectiveRules, info.hasDerive],
    ['pattern', 'source', sourceRules, sourceRules, false]);
  assert.deepEqual(info.samples, [{ seed: 7, generated: { blur: 9 } }, { seed: -1, generated: { blur: 9 } }]);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  const source = fs.readFileSync(path.join(project, 'src/scene.js'), 'utf8');
  variants('set', 'mode=day,night!day');
  assert.deepEqual([read().values.mode, read().values.blur], ['night', 9]);
  const changed = variants('set', 'blur=10..14/2!10,14');
  assert.equal(changed.source, 'override');
  assert.deepEqual(read().declared.controls.pattern.rules, sourceRules);
  assert.deepEqual(read().values.blur, 12);
  assert.match(ok('list'), /blur.*Variants 10\.\.14 step 2.*exclude 10,14/);
  const listed = JSON.parse(ok('list', '--json')).subjects.find(s => s.key === 'backdrop').variants;
  assert.deepEqual(listed.sourceRules, sourceRules);
  assert.deepEqual(listed.effectiveRules, read().seedRules);
  ok('set', 'backdrop.pattern', '8');
  assert.equal(read().values.blur, 12);
  ok('set', 'backdrop.blur', '3');
  variants('drop', 'mode', 'blur');
  assert.deepEqual(read().seedRules, {});
  assert.deepEqual([read().values.mode, read().values.blur], ['day', 3]);
  variants('clear');
  assert.equal(read().seedRules, undefined);
  assert.equal(read().values.blur, 3);
  ok('set', 'backdrop.pattern', '7');
  assert.equal(read().values.blur, 9);
  variants('set', '--replace', '--rules', '{"left":{"oneOf":[15]}}');
  assert.deepEqual([read().values.left, read().values.right, read().values.blur], [15, 15, 4]);
  for (const invalid of [['drop', 'unknown'], ['--sample', '2147483648'], ['set', 'plain.size=*'],
    ['set', 'pattern=*'], ['set', 'blur=-1..10'], ['set', 'blur=3..5/0'], ['set', 'mode=red'],
    ['set', 'blur=1..2!1,2'], ['set', 'right=*'], ['set', '--rules', '{"mode":{"oneOf":[]}}']]) {
    const unchanged = fs.readFileSync(file, 'utf8');
    assert.notEqual(run('variants', 'backdrop', ...invalid).status, 0, invalid.join(' '));
    assert.equal(fs.readFileSync(file, 'utf8'), unchanged);
  }
  variants('set', '--replace', '--rules', '{}');
  assert.deepEqual([read().values.left, read().values.right, read().values.blur], [4, 4, 4]);
  variants('clear');
  assert.equal(read().values.blur, 9);
  assert.equal(fs.readFileSync(path.join(project, 'src/scene.js'), 'utf8'), source);
} finally {
  fs.rmSync(project, { recursive: true, force: true });
}
