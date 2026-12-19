// Run after npm run build. Saving (Ticket #15): `mallestudio save` makes a Subject's current values the code's new
// defaults, on a copy of scripts/fixtures/cli-save with no dev server. After a save the default the source declares
// for each control is the value it had (every control type, a pair's two values and its lock, a color token
// reference, Transitions; React and vanilla), only those literals change, and the Subject file's `defaults` say the
// same. A declaration the command can't write into is reported value by value, never skipped silently. No other
// command changes a default in the source.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const fixture = path.join(root, 'scripts/fixtures/cli-save');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-save-')));
let project;
const works = () => path.join(project, 'dialstudio/works/default');
const file = (subject) => JSON.parse(fs.readFileSync(path.join(works(), `${subject}.json`), 'utf8'));
const source = (name) => fs.readFileSync(path.join(project, 'src', name), 'utf8');
const original = (name) => fs.readFileSync(path.join(fixture, 'src', name), 'utf8');

/** A fresh copy of the fixture for each test, so one save does not change what the next one starts from. */
function fresh() {
  project = fs.mkdtempSync(path.join(scratch, 'project-'));
  fs.cpSync(fixture, project, { recursive: true });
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
/** Every file of the project, by path, to show nothing at all was written. */
function snapshot() {
  const out = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out[path.relative(project, full)] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(project);
  return out;
}
/** `text` with each [before, after] replaced once, failing if a `before` is not there. */
function edited(text, ...changes) {
  for (const [before, after] of changes) {
    assert.ok(text.includes(before), `the fixture has ${before}`);
    text = text.replace(before, after);
  }
  return text;
}

let passed = 0;
async function test(name, body) {
  fresh();
  await body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  await test('save: each default in the source becomes the value it had, every control type, and only those literals change', () => {
    const before = file('card');
    const out = ok(['save', 'card']);
    assert.equal(source('Card.tsx'), edited(original('Card.tsx'),
      ['size: [40, 0, 100]', 'size: [70, 0, 100]'],
      ['visible: true', 'visible: false'],
      ["title: 'Hello'", "title: 'Hi'"],
      // A token reference is a color only in the explicit form; a bare string would make it text.
      ["accent: '#ff0000'", "accent: { type: 'color', default: 'var(--brand)' }"],
      ["default: '#222222'", "default: '#00ff00'"],
      ["default: 'square'", "default: 'circle'"],
      ["options: ['/a.png', '/b.png'] }", "options: ['/a.png', '/b.png'], default: '/b.png' }"],
      ['visualDuration: 0.4, bounce: 0.2', 'visualDuration: 0.8, bounce: 0.5'],
      ["exit: { type: 'spring', stiffness: 200, damping: 25, mass: 1 }", "exit: { type: 'easing', duration: 0.3, ease: [0.4, 0, 0.2, 1] }"],
      // The pair's two values and its lock, saved together: it starts locked now, so its defaults are equal.
      ["of: { padLeft: 16, padRight: 24 }, range: [0, 64, 1], lock: 'unlocked'", "of: { padLeft: 20, padRight: 20 }, range: [0, 64, 1], lock: 'locked'"],
      ['x: [0, -100, 100, 1], y: [0, -50, 50, 1]', 'x: [30, -100, 100, 1], y: [-10, -50, 50, 1]'],
    ), 'the source declares the current values as its defaults, and nothing else in it changed');
    const after = file('card');
    assert.deepEqual(after.defaults, before.values, "the file's defaults are what the source now declares");
    assert.deepEqual(after.values, before.values, 'the current values did not change');
    assert.deepEqual(after.structure, before.structure, 'nor the structure');
    // The declaration the page mirrors into the file names the lock's starting state, which the save changed.
    before.declared.controls.padding.lock = 'locked';
    assert.deepEqual(after.declared, before.declared, 'the mirrored declaration says the pair starts locked, and nothing else changed in it');
    assert.equal(out, [
      'card "Card": saved 14 values (src/Card.tsx)',
      '  card.size 40 → 70',
      '  card.visible true → false',
      '  card.title "Hello" → "Hi"',
      '  card.accent "#ff0000" → "var(--brand)" (a color token reference is a color only in the explicit form, so it became { type: \'color\' })',
      '  card.ink "#222222" → "#00ff00"',
      '  card.shape "square" → "circle"',
      '  card.cover "/a.png" → "/b.png" (inserted default)',
      '  card.enter {"type":"spring","visualDuration":0.4,"bounce":0.2} → {"type":"spring","visualDuration":0.8,"bounce":0.5}',
      '  card.exit {"type":"spring","stiffness":200,"damping":25,"mass":1} → {"type":"easing","duration":0.3,"ease":[0.4,0,0.2,1]} (switched to an easing)',
      '  card.padding unlocked → locked',
      '  card.padLeft 16 → 20',
      '  card.padRight 24 → 20',
      '  card.x 0 → 30',
      '  card.y 0 → -10',
      '',
    ].join('\n'));
    // Every value is at its default now: nothing left to save.
    assert.equal(ok(['save', 'card']), 'card "Card": nothing to save, every value is its default\n');
    const lines = ok(['get', 'card']).split('\n').filter((line) => line.includes(' = '));
    assert.equal(lines.length, 14, 'get lists every value');
    assert.ok(lines.every((line) => line.includes(' (default) ')), `get shows every value at its default: ${lines.join('\n')}`);
  });

  await test('save: a vanilla Subject, and one already at its defaults', () => {
    const before = file('scene');
    assert.equal(ok(['save', 'scene', 'hero']), [
      'scene "Scene": saved 3 values (src/scene.js)',
      '  scene.blur 4 → 12',
      '  scene.tint "#336699" → "#112233"',
      '  scene.fade {"type":"easing","duration":0.3,"ease":[0.25,0.1,0.25,1]} → {"type":"easing","duration":0.6,"ease":[0.25,0.1,0.25,1]}',
      'hero "Hero": nothing to save, every value is its default',
      '',
    ].join('\n'));
    assert.equal(source('scene.js'), edited(original('scene.js'),
      ['blur: [4, 0, 20]', 'blur: [12, 0, 20]'],
      ["tint: '#336699'", "tint: '#112233'"],
      ["fade: { type: 'easing', duration: 0.3,", "fade: { type: 'easing', duration: 0.6,"],
    ));
    assert.deepEqual(file('scene').defaults, before.values);
    assert.equal(source('Card.tsx'), original('Card.tsx'), 'hero, at its defaults, changed nothing');
  });

  await test('save: each value whose declaration can\'t be written is reported with why, and keeps its default', () => {
    const before = file('dynamic');
    const result = run(['save', 'dynamic']);
    assert.equal(result.code, 1, 'exits 1 when anything was not saved');
    assert.equal(result.err, 'error: 3 values were not saved; their defaults stay as they were (see "not saved" above)\n');
    const lines = result.out.split('\n');
    assert.equal(lines[0], 'dynamic "Dynamic": saved 2 of 5 values (src/Dynamic.tsx)');
    assert.equal(lines[1], '  dynamic.size 40 → 60');
    // A number from a name other code reads keeps the name, with the difference beside it.
    assert.equal(lines[2], '  dynamic.gap 8 → 12 (kept GAP, wrote + 4)');
    const notSaved = lines.filter((line) => line.startsWith('  not saved: '));
    assert.equal(notSaved.length, 3, `one line per value not saved:\n${result.out}`);
    assert.match(notSaved[0], /^ {2}not saved: dynamic\.font "Inter" → "Serif": the value comes from FONT, which is exported; not changed$/);
    assert.equal(notSaved[1], '  not saved: dynamic.width 30 → 50: the value comes from start; it cannot be evaluated statically; not changed');
    assert.match(notSaved[2], /^ {2}not saved: dynamic\.photo "\/a\.png" → "data:image\/png;base64,[^"]*…: uploaded images \(data: URLs\) are not written into source$/);
    assert.equal(source('Dynamic.tsx'), edited(original('Dynamic.tsx'),
      ['size: [40, 0, 100]', 'size: [60, 0, 100]'],
      ['gap: [GAP, 0, 40]', 'gap: [GAP + 4, 0, 40]'],
    ), 'only the values that could be saved changed in the source');
    const after = file('dynamic');
    assert.deepEqual(after.defaults, { ...before.defaults, size: 60, gap: 12 }, 'the file\'s defaults take only the saved values');
    assert.deepEqual(after.values, before.values);
  });

  await test('save: a config built by code reports every value it has', () => {
    const before = snapshot();
    const result = run(['save', 'built']);
    assert.equal(result.code, 1);
    assert.equal(result.out, [
      'built "Built": saved 0 of 2 values (src/Dynamic.tsx)',
      '  not saved: built.amount 1 → 1.5: the config is the result of a call, not an object literal',
      '  not saved: built.on true → false: the config is the result of a call, not an object literal',
      '',
    ].join('\n'));
    assert.equal(result.err, 'error: 2 values were not saved; their defaults stay as they were (see "not saved" above)\n');
    assert.deepEqual(snapshot(), before, 'nothing was written');
  });

  await test("save: a pair's lock and values are saved together or not at all", () => {
    const before = snapshot();
    const result = run(['save', 'paired']);
    assert.equal(result.code, 1);
    assert.equal(result.out, [
      'paired "Paired": saved 0 of 3 values (src/Paired.tsx)',
      '  not saved: paired.spacing unlocked → locked: saved only together with paired.spaceLeft (a pair\'s lock and values go together), which can\'t be: the value comes from inset; it cannot be evaluated statically; not changed',
      '  not saved: paired.spaceLeft 8 → 24: the value comes from inset; it cannot be evaluated statically; not changed',
      '  not saved: paired.spaceRight 16 → 24: saved only together with paired.spaceLeft (a pair\'s lock and values go together), which can\'t be: the value comes from inset; it cannot be evaluated statically; not changed',
      '',
    ].join('\n'));
    assert.deepEqual(snapshot(), before, 'neither the lock nor the other value was written: the pair would start locked with two different defaults');
  });

  await test("save: a timeline's file is reported as the dock's to save, value by value", () => {
    const before = snapshot();
    const result = run(['save', 'intro']);
    assert.equal(result.code, 1);
    const why = 'a timeline (useDialTimeline or createDialTimeline, src/Intro.tsx:5): save it with Save changes in the timeline dock; mallestudio save writes Subjects declared with useDialKit or createDialKit';
    assert.equal(result.out, [
      'intro "Intro": saved 0 of 2 values (src/Intro.tsx)',
      `  not saved: intro.title.at 0.4 → 0.6: ${why}`,
      `  not saved: intro.title.from.opacity 0 → 0.2: ${why}`,
      '',
    ].join('\n'));
    assert.deepEqual(snapshot(), before, 'nothing was written');
  });

  await test('save: a default the code changed since the page last ran is not overwritten', () => {
    // The code says 45 now; the file still has the 40 the page last saw, so 70 was tuned against another default.
    fs.writeFileSync(path.join(project, 'src/Card.tsx'), original('Card.tsx').replace('size: [40, 0, 100]', 'size: [45, 0, 100]'));
    const result = run(['save', 'card']);
    assert.equal(result.code, 1);
    assert.ok(result.out.includes("\n  not saved: card.size 40 → 70: the source no longer declares the default the Subject file has (the code changed since the page last ran); open the page with the dev server once so it records the code's defaults, then save again\n"), result.out);
    assert.ok(source('Card.tsx').includes('size: [45, 0, 100]'), 'the code keeps its own default');
    assert.ok(source('Card.tsx').includes("title: 'Hi'"), 'the other values are saved');
    assert.equal(file('card').defaults.size, 40, 'and the file keeps the default the page saw');
  });

  await test('save --all saves every Subject; --json gives the same as objects', () => {
    const result = run(['save', '--all', '--json']);
    assert.equal(result.code, 1, 'some values were not saved');
    const reports = JSON.parse(result.out);
    assert.deepEqual(reports.map((report) => report.subject), ['built', 'card', 'dynamic', 'hero', 'intro', 'paired', 'scene']);
    const card = reports.find((report) => report.subject === 'card');
    assert.equal(card.saved.length, 14);
    assert.deepEqual(card.saved[0], { path: 'card.size', from: 40, to: 70, file: 'src/Card.tsx', line: 5 });
    assert.deepEqual(card.saved.find((entry) => entry.path === 'card.padding'), { path: 'card.padding', from: false, to: true, lock: true, file: 'src/Card.tsx', line: 15 });
    assert.deepEqual(reports.find((report) => report.subject === 'dynamic').notSaved.map((entry) => entry.path), ['dynamic.font', 'dynamic.width', 'dynamic.photo']);
    assert.deepEqual(reports.find((report) => report.subject === 'hero'), { subject: 'hero', label: 'Hero', files: [], saved: [], notSaved: [] });
    for (const subject of ['card', 'scene']) assert.deepEqual(file(subject).defaults, file(subject).values, `${subject}'s defaults are its values`);
  });

  await test('save: refusals change nothing', () => {
    const before = snapshot();
    const refused = (args, message, code = 2) => {
      const result = run(args);
      assert.equal(result.code, code, `mallestudio ${args.join(' ')} exits ${code}`);
      assert.equal(result.err, `error: ${message}\n`);
      assert.equal(result.out, '');
      assert.deepEqual(snapshot(), before, 'nothing written');
    };
    refused(['save'], 'name the Subjects to save, or --all; usage: mallestudio save <subject>... | --all');
    refused(['save', 'card', '--all'], 'name Subjects or --all, not both; usage: mallestudio save <subject>... | --all');
    refused(['save', 'card.size'], "save takes Subjects, not controls: a Subject's values are saved together (mallestudio save card)");
    refused(['save', 'crad'], 'no Subject "crad"; did you mean card?', 1);
    refused(['save', 'card', '--force'], 'unknown option --force; usage: mallestudio save <subject>... | --all');
  });

  await test('without save, no command changes a default in the source', () => {
    const sources = () => Object.fromEntries(['Card.tsx', 'scene.js', 'Dynamic.tsx'].map((name) => [name, source(name)]));
    const before = sources();
    ok(['set', 'card.size', '90', 'card.padding', 'unlocked', 'card.padLeft', '5', 'card.accent', '--ink', 'card.enter', '{"type":"spring","visualDuration":0.2,"bounce":0}']);
    ok(['set', 'scene.blur', '0']);
    ok(['move', 'card.size', '--section', '布局']);
    ok(['label', 'card.size', '尺寸']);
    ok(['hint', 'card.size', '卡片的宽度']);
    ok(['section', 'card', '布局', '--collapsed']);
    ok(['archive', 'card']);
    ok(['restore', 'card']);
    ok(['list']);
    ok(['get', 'card']);
    assert.deepEqual(sources(), before, 'every source file is byte for byte as it was');
    assert.equal(file('card').values.size, 90, 'while the current values did change');
  });

  console.log(`mallestudio save: ${passed} checks passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
