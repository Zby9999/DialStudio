// Run after npm run build. The paired control on the command line (Ticket #22), on a copy of scripts/fixtures/cli-add:
// `mallestudio add` declares a pair in the source and records its two values, their names and the lock in the Subject
// file; `mallestudio set` sets each value on its own or both at once, and keeps a locked pair's values equal; the
// pair's label and each value's name are held to their label limits; organizing treats the pair as one control.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-pair-')));
const project = path.join(scratch, 'project');
fs.cpSync(path.join(root, 'scripts/fixtures/cli-add'), project, { recursive: true });
const works = path.join(project, 'dialstudio/works/default');
const source = (file) => fs.readFileSync(path.join(project, 'src', file), 'utf8');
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
function snapshot() {
  const out = {};
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else out[path.relative(project, full)] = fs.readFileSync(full, 'utf8');
    }
  };
  visit(project);
  return out;
}
function fails(args, message, code = 1) {
  const before = snapshot();
  const result = run(args);
  assert.equal(result.code, code, `mallestudio ${args.join(' ')} exits ${code} (stdout: ${result.out}, stderr: ${result.err})`);
  assert.equal(result.err, `error: ${message}\n`, `mallestudio ${args.join(' ')} says why`);
  assert.deepEqual(snapshot(), before, `mallestudio ${args.join(' ')} changes nothing`);
}

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('add: a pair is declared in the source with its two value keys, its range and its lock', () => {
    const out = ok(['add', 'hero.padding', 'pair', 'padLeft=16', 'padRight=24', '0', '64', '--label', '内边距', '--names', '左,右', '--lock', '--section', '布局']);
    assert.equal(out, 'added hero.padding pair padLeft 16, padRight 24 (0..64 step 1, lock unlocked) "内边距" in section "布局" (src/App.tsx:10)\nin code: hero.padLeft, hero.padRight; hero.padding is true while locked\n');
    assert.ok(source('App.tsx').includes("    padding: { type: 'pair', of: { padLeft: 16, padRight: 24 }, range: [0, 64], lock: 'unlocked' },\n"), source('App.tsx'));
  });

  test('add: the Subject file gets both values, their names, the lock and one place in the Section', () => {
    const hero = file('hero');
    assert.deepEqual([hero.values.padLeft, hero.values.padRight, hero.values.padding], [16, 24, false]);
    assert.deepEqual([hero.defaults.padLeft, hero.defaults.padRight, hero.defaults.padding], [16, 24, false]);
    assert.deepEqual(hero.declared.controls.padding, { type: 'pair', keys: ['padLeft', 'padRight'], ranges: [[0, 64, 1], [0, 64, 1]], lock: 'unlocked' });
    assert.deepEqual(hero.structure.controls.padding, { label: '内边距' });
    assert.deepEqual(hero.structure.controls.padLeft, { label: '左' });
    assert.deepEqual(hero.structure.controls.padRight, { label: '右' });
    assert.deepEqual(hero.structure.sections, [{ label: '布局', controls: ['size', 'padding'] }], 'a pair takes one place in its Section');
  });

  test('add: a pair without a lock holds no value under its own key, and a step is written when given', () => {
    ok(['add', 'hero.margin', 'pair', 'marginTop=8', 'marginBottom=8', '0', '40', '2', '--label', '外边距', '--names', '上边距,下边距']);
    assert.deepEqual([file('hero').structure.controls.marginTop, file('hero').structure.controls.marginBottom], [{ label: '上边距' }, { label: '下边距' }], 'a name three CJK characters wide fits (#63)');
    assert.ok(source('App.tsx').includes("    margin: { type: 'pair', of: { marginTop: 8, marginBottom: 8 }, range: [0, 40, 2] },\n"), source('App.tsx'));
    const hero = file('hero');
    assert.equal('margin' in hero.values, false);
    assert.equal(hero.declared.controls.margin.lock, undefined);
  });

  test('add: a position is a pair whose values each have their own range, negative allowed, with no lock', () => {
    const out = ok(['add', 'hero.position', 'pair', 'x=0,-100,100', 'y=-10,-50,50,5', '--label', '位置', '--names', 'X,Y']);
    assert.equal(out, 'added hero.position pair x 0 (-100..100 step 10), y -10 (-50..50 step 5) "位置" (src/App.tsx:12)\nin code: hero.x, hero.y\n');
    assert.ok(source('App.tsx').includes("    position: { type: 'pair', of: { x: [0, -100, 100], y: [-10, -50, 50, 5] } },\n"), source('App.tsx'));
    const hero = file('hero');
    assert.deepEqual(hero.declared.controls.position, { type: 'pair', keys: ['x', 'y'], ranges: [[-100, 100, 10], [-50, 50, 5]] });
    assert.deepEqual([hero.values.x, hero.values.y], [0, -10]);
    assert.ok(ok(['list', 'hero']).includes('  position "位置" pair x -100..100 step 10, y -50..50 step 5\n    x "X" = 0 (default) value of position\n    y "Y" = -10 (default) value of position\n'), ok(['list', 'hero']));
    assert.equal(ok(['set', 'hero.x', '-80', 'hero.y', '45']), 'hero.x 0 → -80\nhero.y -10 → 45\n');
    fails(['set', 'hero.y', '-60'], 'hero.y: -60 is outside -50..50');
  });

  test('add: names and keys are checked before anything is written', () => {
    fails(['add', 'hero.inset', 'pair', 'insetA=0,0,10', 'insetB=0,0,20', '--label', '内缩', '--names', '左,右', '--lock'], 'hero.inset: a pair with a lock keeps its two values equal while locked, so they need one range; give both the same range');
    fails(['add', 'hero.inset', 'pair', 'insetA=1', 'insetB=2', '0', '9', '--label', '内缩', '--names', '左,右', '--locked'], 'hero.inset: it starts locked, so its two defaults must be equal (insetA 1, insetB 2)');
    fails(['add', 'hero.inset', 'pair', 'a=1', 'b=1', '0', '9', '--label', '内缩'], 'hero.inset needs --names <value name>,<value name>: the name shown on each of its two values', 2);
    fails(['add', 'hero.inset', 'pair', 'insetA=1', 'insetB=1', '0', '9', '--label', '内缩', '--names', '左侧的内缩边距,右'], 'hero.insetA: the label "左侧的内缩边距" is 7 wide, over the 5 the name of one value of a pair may be (a CJK character counts 1); shorten it');
    fails(['add', 'hero.inset', 'pair', 'insetA=1', 'insetB=1', '0', '9', '--label', '四周留白的内缩距离值', '--names', '左,右'], 'hero.inset: the label "四周留白的内缩距离值" is 10 wide, over the 7 a control label may be (a CJK character counts 1); shorten it and put the explanation in the hint: --label <short label> --hint "四周留白的内缩距离值"');
    fails(['add', 'hero.inset', 'pair', 'size=1', 'insetB=1', '0', '9', '--label', '内缩', '--names', '左,右'], 'hero already has a control "size" (src/App.tsx:9)');
    // A pair's key names the pair, its values are read by their own keys: one name for both breaks the declaration.
    fails(['add', 'hero.insetA', 'pair', 'insetA=1', 'insetB=1', '0', '9', '--label', '内缩', '--names', '左,右'], 'hero.insetA: the pair and one of its values are both called insetA; give the pair a name of its own (hero.insetPair pair insetA=… insetB=…)');
    fails(['add', 'hero.inset', 'pair', 'padLeft=1', 'insetB=1', '0', '9', '--label', '内缩', '--names', '左,右'], 'hero already has a value "padLeft" (in the pair hero.padding)');
    fails(['add', 'hero.inset', 'pair', 'insetA=1', 'insetA=2', '0', '9', '--label', '内缩', '--names', '左,右'], 'hero.inset: a pair takes <key>=<default> <key>=<default> <min> <max> [<step>], or <key>=<default>,<min>,<max>[,<step>] twice, with two different keys; got insetA=1 insetA=2 0 9');
    fails(['add', 'hero.inset', 'pair', 'insetA=10', 'insetB=1', '0', '9', '--label', '内缩', '--names', '左,右'], 'hero.inset: insetA default 10 is outside 0..9');
  });

  test('list and get: the pair, then each of its values by its own path', () => {
    const out = ok(['list', 'hero']);
    assert.ok(out.includes('    padding "内边距" = unlocked (default) pair padLeft, padRight 0..64 step 1, lock\n      padLeft "左" = 16 (default) value of padding\n      padRight "右" = 24 (default) value of padding\n'), out);
    assert.equal(ok(['get', 'hero.padRight']), 'hero.padRight = 24 (default)\n');
  });

  test('set: each value on its own, or both at once', () => {
    assert.equal(ok(['set', 'hero.padLeft', '20']), 'hero.padLeft 16 → 20\n');
    assert.equal(file('hero').values.padRight, 24, 'the other value is untouched while unlocked');
    assert.equal(ok(['set', 'hero.padLeft', '10', 'hero.padRight', '30']), 'hero.padLeft 20 → 10\nhero.padRight 24 → 30\n');
    fails(['set', 'hero.padRight', '65'], 'hero.padRight: 65 is outside 0..64');
  });

  test('set: locking makes the second value equal the first; a locked pair moves together', () => {
    assert.equal(ok(['set', 'hero.padding', 'locked']), 'hero.padding false → true (hero.padRight follows hero.padLeft: 30 → 10)\n');
    assert.deepEqual([file('hero').values.padLeft, file('hero').values.padRight, file('hero').values.padding], [10, 10, true]);
    assert.equal(ok(['set', 'hero.padRight', '40']), 'hero.padRight 10 → 40 (locked: hero.padLeft too)\n');
    assert.deepEqual([file('hero').values.padLeft, file('hero').values.padRight], [40, 40]);
    assert.equal(ok(['set', 'hero.padLeft', '12', 'hero.padRight', '12']), 'hero.padLeft 40 → 12\nhero.padRight 40 → 12\n');
    fails(['set', 'hero.padLeft', '1', 'hero.padRight', '2'], 'hero.padding is locked, so hero.padLeft and hero.padRight stay equal; give them one value, or unlock first: mallestudio set hero.padding unlocked');
    assert.equal(ok(['set', 'hero.padding', 'unlocked', 'hero.padLeft', '1', 'hero.padRight', '2']), 'hero.padding true → false\nhero.padLeft 12 → 1\nhero.padRight 12 → 2\n');
    fails(['set', 'hero.margin', 'locked'], 'hero.margin has no lock; set its values: hero.marginTop, hero.marginBottom');
  });

  test('organize: a value is named like a control but moves only with its pair', () => {
    ok(['label', 'hero.padLeft', '起']);
    assert.deepEqual(file('hero').structure.controls.padLeft, { label: '起' });
    fails(['label', 'hero.padLeft', '起点的位置坐标'], 'hero.padLeft: the label "起点的位置坐标" is 7 wide, over the 5 the name of one value of a pair may be (a CJK character counts 1); shorten it and put the explanation in the hint: mallestudio hint hero.padLeft "起点的位置坐标"');
    fails(['move', 'hero.padLeft', '--no-section'], 'hero.padLeft is a value of the pair hero.padding; move the pair: mallestudio move hero.padding …');
    ok(['move', 'hero.padding', '--no-section']);
    assert.deepEqual(file('hero').structure.sections, [{ label: '布局', controls: ['size'] }]);
  });

  console.log(`mallestudio pair: ${passed} checks passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
