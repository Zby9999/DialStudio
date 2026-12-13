// Offline authoring of a Seed and its current value, including the separate, explicit Save operation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'seeds-'));
const source = () => fs.readFileSync(path.join(project, 'src/scene.js'), 'utf8');
const subject = () => fs.readFileSync(path.join(project, 'dialstudio/works/default/backdrop.json'), 'utf8');
function run(args, refusal) {
  const before = [source(), subject()];
  const result = spawnSync(process.execPath, [path.join(root, 'dist/writer/cli.js'), ...args], { cwd: project, encoding: 'utf8' });
  if (!refusal) {
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  assert.ok(result.status > 0, args.join(' '));
  assert.match(result.stderr, refusal);
  assert.deepEqual([source(), subject()], before, 'the whole refused request leaves source and values intact');
}
try {
  fs.cpSync(path.join(root, 'scripts/fixtures/cli-add'), project, { recursive: true });
  run(['add', 'backdrop.pattern', 'seed', '42', '--label', '种子', '--hint', '改变图案']);
  assert.match(source(), /pattern: \{ type: 'seed', default: 42 \}/);
  assert.equal(JSON.parse(subject()).declared.controls.pattern.type, 'seed');
  assert.equal(JSON.parse(subject()).structure.controls.pattern.hint, '改变图案');
  for (const invalid of ['3.2', '2147483648', '-2147483649', 'NaN', '']) {
    run(['set', 'backdrop.blur', '11', 'backdrop.pattern', invalid], /integer/);
  }
  run(['add', 'backdrop.other', 'seed', '--label', '另一枚'], /only one Seed/);
  const paper = () => JSON.parse(fs.readFileSync(path.join(project, 'dialstudio/works/default/hero.json'), 'utf8'));
  const incomplete = path.join(project, 'dialstudio/works/default/background.json');
  fs.writeFileSync(incomplete, '{"values":');
  run(['set', 'backdrop.pattern', '17'], /background.json/);
  assert.equal(fs.readFileSync(incomplete, 'utf8'), '{"values":');
  fs.writeFileSync(incomplete, JSON.stringify({ values: { size: 60 }, defaults: { size: 40 } }));
  run(['set', 'backdrop.pattern', '17']);
  assert.deepEqual(JSON.parse(fs.readFileSync(incomplete)).values, { size: 40 });
  fs.writeFileSync(incomplete, JSON.stringify({ values: { size: 60 } }));
  run(['set', 'backdrop.pattern', '18'], /background.size.*default/);
  assert.deepEqual(JSON.parse(fs.readFileSync(incomplete)).values, { size: 60 });
  fs.unlinkSync(incomplete);
  run(['set', 'backdrop.blur', '8', 'hero.size', '60']);
  const selected = JSON.parse(run(['set', 'backdrop:种子', '65', '--json']));
  assert.equal(JSON.parse(subject()).values.blur, 4, 'a fresh Seed gets a fresh set of parameters');
  assert.equal(paper().values.size, 40, 'sibling controls switch with the Seed');
  assert.ok(selected.some(({path, from, to}) => path === 'hero.size' && from === 60 && to === 40));
  run(['set', 'backdrop.blur', '12', 'backdrop.pattern', '66', 'hero.size', '33']);
  run(['set', 'backdrop.pattern', '66']);
  assert.equal(JSON.parse(subject()).values.blur, 12, 'explicit values override defaults in any order');
  assert.equal(paper().values.size, 33, 'reselecting the Seed keeps all edits');
  const batch = JSON.stringify([['set', 'backdrop.pattern', '67'], ['get', 'backdrop.blur']]);
  run(['batch', batch]);
  assert.equal(JSON.parse(subject()).values.blur, 4);
  assert.equal(paper().values.size, 40, 'a batch also discovers siblings when only the Seed is named');
  run(['set', 'backdrop.pattern', '2147483647']);
  assert.equal(JSON.parse(subject()).values.pattern, 2147483647);
  run(['add', 'hero.random', 'seed', '--label', '编号']);
  assert.equal(paper().defaults.random, 0);
  run(['set', 'hero.random', '9', 'backdrop.blur', '11']);
  run(['batch', JSON.stringify([['label', 'backdrop.pattern', '图案'], ['set', 'backdrop:图案', '-2147483648']])]);
  assert.equal(paper().values.random, 9);
  assert.equal(JSON.parse(subject()).values.pattern, -2147483648);
  assert.equal(JSON.parse(subject()).defaults.pattern, 42);
  run(['save', 'backdrop']);
  assert.match(source(), /pattern: \{ type: 'seed', default: -2147483648 \}/);
  assert.equal(JSON.parse(subject()).defaults.pattern, -2147483648);
  console.log('  ✓ add, validate, set and save a Seed without changing its control type');
} finally {
  fs.rmSync(project, { recursive: true, force: true });
}
