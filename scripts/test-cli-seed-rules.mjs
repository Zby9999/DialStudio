// The compiled CLI works entirely from files, even when the project cannot be imported.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'seed-rules-'));
const file = path.join(project, 'dialstudio/works/default/backdrop.json');
const module = path.join(project, 'src/scene.js');
const source = () => fs.readFileSync(module, 'utf8');
const read = () => JSON.parse(fs.readFileSync(file));
function run(...args) {
  return spawnSync(process.execPath, [path.join(root, 'dist/writer/cli.js'), ...args], { cwd: project, encoding: 'utf8' });
}
function ok(...args) {
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
function refuse(...args) {
  const before = [source(), read()];
  const result = run(...args);
  assert.equal(result.status, 1, result.stdout);
  assert.deepEqual([source(), read()], before);
  return result.stdout + result.stderr;
}
try {
  fs.cpSync(path.join(root, 'scripts/fixtures/cli-add'), project, { recursive: true });
  const legacy = read();
  const original = source();
  fs.writeFileSync(file, JSON.stringify({ ...legacy, retired: { pattern: { value: 6, default: 1, control: { type: 'seed' } } } }));
  ok('add', 'backdrop.pattern', 'seed', '7', '--no-code', '--label', 'Pattern', '--rules', '{"blur":{"oneOf":[3]}}');
  assert.equal(source(), original);
  assert.deepEqual(read().values, { blur: 3, pattern: 6 });
  assert.equal(read().defaults.pattern, 7);
  assert.equal(read().retired, undefined);
  fs.writeFileSync(file, JSON.stringify(legacy));
  for (const rules of [{ left: { oneOf: [12] }, right: { oneOf: [12] } }, { left: { oneOf: [12] } }]) {
    ok('add', 'backdrop.padding', 'pair', 'left=4', 'right=4', '0', '64', '--label', 'Pad', '--names', 'L,R', '--lock');
    ok('add', 'backdrop.pattern', 'seed', '7', '--label', 'Seed', '--rules', JSON.stringify(rules));
    ok('set', 'backdrop.padding', 'locked');
    assert.match(refuse('save', 'backdrop'), /locked Pair/);
    if (rules.right) {
      fs.writeFileSync(module, source().replace('rules:', 'derive(s) { return {} }, rules:'));
      const withMethod = read();
      withMethod.declared.controls.pattern.hasDerive = true;
      fs.writeFileSync(file, JSON.stringify(withMethod));
      assert.match(refuse('save', 'backdrop'), /locked Pair/);
    }
    fs.writeFileSync(file, JSON.stringify(legacy));
    fs.writeFileSync(module, original);
  }
  ok('add', 'backdrop.padding', 'pair', 'left=4', 'right=4', '0', '64', '--label', 'Pad', '--names', 'L,R', '--lock');
  ok('set', 'backdrop.padding', 'locked');
  fs.writeFileSync(module, source().replace('right: 4', 'right: 6'));
  assert.match(refuse('save', 'backdrop'), /locked Pair|changed/);
  fs.writeFileSync(file, JSON.stringify(legacy));
  fs.writeFileSync(module, original);
  ok('add', 'backdrop.padding', 'pair', 'left=4', 'right=4', '0', '64', '--label', 'Pad', '--names', 'L,R', '--locked');
  ok('add', 'backdrop.pattern', 'seed', '7', '--label', 'Seed', '--rules', '{"left":{"oneOf":[12]}}');
  ok('set', 'backdrop.padding', 'unlocked');
  ok('save', 'backdrop');
  assert.deepEqual(JSON.parse(ok('get', 'backdrop', '--json'))[0].seedState.generated, { left: 12 });
  assert.deepEqual(JSON.parse(ok('save', 'backdrop', '--json'))[0].saved, []);
  ok('set', 'backdrop.pattern', '8');
  assert.equal(read().values.right, 4);
  fs.writeFileSync(file, JSON.stringify(legacy));
  fs.writeFileSync(module, original);
  const add = ['add', 'backdrop.pattern', 'seed', '7', '--label', 'Pattern', '--rules'];
  assert.match(refuse(...add, '{"oops":true}'), /oops/);
  ok(...add, '{"blur":{"oneOf":[9]}}');
  assert.match(source(), /rules:.*blur:.*oneOf:/);
  assert.deepEqual(read().seedState, { version: 1, key: 'pattern', seed: 7, generated: { blur: 9 } });
  assert.equal(read().values.blur, 9);
  ok('set', 'backdrop.blur', '11', 'backdrop.pattern', '8');
  assert.equal(read().values.blur, 11);
  ok('set', 'backdrop.pattern', '9');
  assert.equal(read().values.blur, 9);
  const [item] = JSON.parse(ok('get', 'backdrop.blur', '--json'));
  assert.deepEqual([item.default, item.effectiveDefault], [4, 9]);
  assert.match(ok('list', 'backdrop'), /Seed default 9/);
  assert.doesNotMatch(ok('list', '--brief', 'backdrop'), /Seed default/);
  const clean = read();
  const wrong = structuredClone(clean);
  wrong.seedState.generated.blur = 8;
  fs.writeFileSync(file, JSON.stringify(wrong));
  assert.match(refuse('save', 'backdrop'), /metadata/);
  fs.writeFileSync(file, JSON.stringify(clean));
  const [saved] = JSON.parse(ok('save', 'backdrop', '--json'));
  assert.deepEqual(saved.saved.map(s => s.path), ['backdrop.pattern']);
  assert.match(source(), /blur: \[4, 0, 20\]/);
  assert.match(source(), /default: 9, rules:/);
  assert.deepEqual(JSON.parse(ok('save', 'backdrop', '--json'))[0].saved, []);

  const callback = 'derive: coordinate /* keep this */';
  fs.writeFileSync(module, "import { coordinate } from './coordinate.js';\n" + source().replace('rules:', callback + ', rules:'));
  fs.writeFileSync(path.join(project, 'src/coordinate.js'), "throw Error('CLI must never import this'); export const coordinate = () => ({blur: 2});");
  const metadata = read();
  metadata.declared.controls.pattern.hasDerive = true;
  fs.writeFileSync(file, JSON.stringify(metadata));
  ok('set', 'backdrop.pattern', '10', 'backdrop.blur', '9');
  assert.deepEqual(read().seedState.pending, { explicitKeys: ['blur'] });
  assert.match(refuse('save', 'backdrop'), /pending.*page/i);
  const result = JSON.parse(ok('batch', JSON.stringify([
    ['set', 'backdrop.pattern', '11'], ['set', 'backdrop.blur', '9'], ['get', 'backdrop.blur'],
  ]), '--json'));
  assert.deepEqual(result[0][0].pendingSubjects, ['backdrop']);
  assert.equal(result[2][0].derivePending, true);
  assert.deepEqual(read().seedState.pending.explicitKeys, ['blur']);
  const resolved = read();
  delete resolved.seedState.pending;
  resolved.seedState.generated.blur = 2;
  fs.writeFileSync(file, JSON.stringify(resolved));
  ok('save', 'backdrop');
  assert.ok(source().includes(callback));
  assert.match(source(), /blur: \[9, 0, 20\]/);
  ok('copy', 'backdrop', 'shadow', '--label', 'Shadow');
  assert.equal(source().split(callback).length, 3);
  ok('set', 'shadow.blur', '4');
  assert.equal(read().values.blur, 9);
  ok('set', 'backdrop.pattern', '12');
  const invalid = read();
  invalid.seedState.version = 2;
  fs.writeFileSync(file, JSON.stringify(invalid));
  assert.match(refuse('set', 'backdrop.pattern', '12'), /metadata/);
  invalid.seedState.version = 1;
  invalid.seedState.generated.blur = 'illegal';
  fs.writeFileSync(file, JSON.stringify(invalid));
  assert.match(refuse('set', 'backdrop.pattern', '13'), /metadata/);
  invalid.seedState.generated.blur = 9;
  delete invalid.seedState.pending;
  fs.writeFileSync(file, JSON.stringify(invalid));
  const shared = source().match(/pattern: (\{ type: 'seed'.*? \}) \}, \{ id:/)[1];
  fs.writeFileSync(module, 'const shared = { pattern: ' + shared + ' };\n' + source().replaceAll('pattern: ' + shared, '...shared'));
  assert.match(refuse('save', 'backdrop'), /shared|spread/);
} finally {
  fs.rmSync(project, { recursive: true, force: true });
}
