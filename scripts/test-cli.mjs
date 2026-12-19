// Run after npm run build. The command line's seam (Spec, Testing Decisions): `mallestudio list|get|set` on a copy
// of a fixture project (scripts/fixtures/cli-project), asserting what it prints and what the Subject files hold.
// No dev server runs here: this is the "page not running" case, where `set` writes the file itself.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listWorks } from './lib/studio-workbench.mjs';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-cli-')));
const project = path.join(scratch, 'project');
fs.cpSync(path.join(root, 'scripts/fixtures/cli-project'), project, { recursive: true });
const works = path.join(project, 'dialstudio/works/default');
const fileText = (subject) => fs.readFileSync(path.join(works, `${subject}.json`), 'utf8');
const file = (subject) => JSON.parse(fileText(subject));

function run(args, cwd = project) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}
function ok(args, cwd) {
  const result = run(args, cwd);
  assert.equal(result.code, 0, `mallestudio ${args.join(' ')} exits 0 (stderr: ${result.err})`);
  assert.equal(result.err, '', `mallestudio ${args.join(' ')} prints nothing to stderr`);
  return result.out;
}
function fails(args, message, code = 1) {
  const before = fs.readdirSync(works).map((name) => fs.readFileSync(path.join(works, name), 'utf8'));
  const result = run(args);
  assert.equal(result.code, code, `mallestudio ${args.join(' ')} exits ${code} (stdout: ${result.out}, stderr: ${result.err})`);
  assert.equal(result.out, '', `mallestudio ${args.join(' ')} prints nothing to stdout`);
  assert.equal(result.err, message + '\n', `mallestudio ${args.join(' ')} says why in one line`);
  const after = fs.readdirSync(works).map((name) => fs.readFileSync(path.join(works, name), 'utf8'));
  assert.deepEqual(after, before, `mallestudio ${args.join(' ')} leaves every file as it was`);
}

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('list: every Subject and control with key, label, Section, current value, default value and declaration', () => {
    assert.equal(ok(['list']), [
      'backdrop "Backdrop"',
      '  blur (no label) = 4 (default) slider 0..20 step 1',
      'hero "Hero"',
      '  size "大小" = 60 (default 40) slider 0..100 step 0.5 hint "主标题的字号"',
      '  mode "模式" = "b" (default "a") select a|b|c',
      '  title "标题" = "你好" (default "Hello") text',
      '  enter "入场" = {"type":"spring","visualDuration":0.3,"bounce":0.2} (default) transition',
      '  section "布局"',
      '    gap "间距" = 8 (default) slider 0..32 step 1',
      '    origin "原点" pair originX, originY -1..1 step 0.1',
      '      originX "X" = 0 (default) value of origin',
      '      originY "Y" = 0 (default) value of origin',
      '  section "外观"',
      '    tint "色调" = "#ff0000" (default) color',
      '    visible "显示" = true (default) toggle',
      'legacy (no declaration yet: open the page once to record types and ranges)',
      '  speed (no label) = 2 (default 1) number',
      '  loop (no label) = false (default) boolean',
      '',
    ].join('\n'));
  });

  test('list --brief: the tidy check keeps every key, label, Section, type, hint and pair relationship', () => {
    assert.equal(ok(['list', '--brief', 'hero']), [
      'hero "Hero"',
      '  size "大小" slider hint "主标题的字号"',
      '  mode "模式" select a|b|c',
      '  title "标题" text',
      '  enter "入场" transition',
      '  section "布局"',
      '    gap "间距" slider',
      '    origin "原点" pair originX, originY -1..1 step 0.1',
      '      originX "X" value of origin',
      '      originY "Y" value of origin',
      '  section "外观"',
      '    tint "色调" color',
      '    visible "显示" toggle',
      '',
    ].join('\n'));
    assert.equal(ok(['list', '--brief', 'legacy']), [
      'legacy (no declaration yet: open the page once to record types and ranges)',
      '  speed (no label) number',
      '  loop (no label) boolean',
      '',
    ].join('\n'));
    fails(['list', '--brief', '--json'], 'error: give --brief or --json, not both', 2);
  });

  test('list <text>: filters by label, key or Section, case-insensitively; a Subject or Section match keeps all its controls', () => {
    assert.equal(ok(['list', 'size']), 'hero "Hero"\n  size "大小" = 60 (default 40) slider 0..100 step 0.5 hint "主标题的字号"\n');
    assert.equal(ok(['list', '间距']), 'hero "Hero"\n  section "布局"\n    gap "间距" = 8 (default) slider 0..32 step 1\n');
    assert.equal(ok(['list', 'ORIGIN']), 'hero "Hero"\n  section "布局"\n    origin "原点" pair originX, originY -1..1 step 0.1\n      originX "X" = 0 (default) value of origin\n      originY "Y" = 0 (default) value of origin\n');
    assert.equal(ok(['list', '外观']), 'hero "Hero"\n  section "外观"\n    tint "色调" = "#ff0000" (default) color\n    visible "显示" = true (default) toggle\n');
    assert.equal(ok(['list', 'backdrop']), 'backdrop "Backdrop"\n  blur (no label) = 4 (default) slider 0..20 step 1\n');
    assert.equal(ok(['list', 'nothing-like-this']), 'no control matches "nothing-like-this"\n');
  });

  test('list --json: the same, structured, with each control\'s Section and hint', () => {
    const list = JSON.parse(ok(['list', '--json']));
    assert.deepEqual(list.subjects.map((subject) => subject.key), ['backdrop', 'hero', 'legacy']);
    const hero = list.subjects[1];
    assert.equal(hero.label, 'Hero');
    assert.deepEqual(hero.sections, [{ label: '布局', controls: ['gap', 'origin'], capacity: null }, { label: '外观', controls: ['tint', 'visible'], capacity: null }]);
    assert.deepEqual(hero.controls.map((control) => control.key), ['size', 'mode', 'title', 'enter', 'gap', 'origin', 'originX', 'originY', 'tint', 'visible'], 'in the order the sidebar shows them');
    assert.deepEqual(hero.controls[0], { key: 'size', path: 'hero.size', label: '大小', hint: '主标题的字号', section: null, type: 'slider', value: 60, default: 40, min: 0, max: 100, step: 0.5 });
    assert.deepEqual(hero.controls[4], { key: 'gap', path: 'hero.gap', label: '间距', hint: null, section: '布局', type: 'slider', value: 8, default: 8, min: 0, max: 32, step: 1 });
    assert.deepEqual(hero.controls[1].options, ['a', 'b', { value: 'c', label: 'Cee' }]);
    assert.deepEqual(list.subjects[0].sections, []);
    assert.deepEqual(list.subjects[2].controls[0], { key: 'speed', path: 'legacy.speed', label: null, hint: null, section: null, type: 'number', value: 2, default: 1 });
  });

  test('list finds the project from a folder inside it, or from --root', () => {
    assert.equal(ok(['list', 'blur'], path.join(project, 'src')), 'backdrop "Backdrop"\n  blur (no label) = 4 (default) slider 0..20 step 1\n');
    assert.equal(ok(['list', 'blur', '--root', project], scratch), 'backdrop "Backdrop"\n  blur (no label) = 4 (default) slider 0..20 step 1\n');
    const result = run(['list'], scratch);
    assert.equal(result.code, 1);
    assert.equal(result.err, `error: no dialstudio/works folder in ${scratch} or above it; open the page with the dev server once, or pass --root <project>\n`);
  });

  test('get: one value per line, or a whole Subject', () => {
    assert.equal(ok(['get', 'hero.size']), 'hero.size = 60 (default 40)\n');
    assert.equal(ok(['get', 'hero.size', 'hero.mode', 'legacy.loop']), 'hero.size = 60 (default 40)\nhero.mode = "b" (default "a")\nlegacy.loop = false (default)\n');
    assert.equal(ok(['get', 'backdrop']), 'backdrop "Backdrop"\n  blur (no label) = 4 (default) slider 0..20 step 1\n');
    assert.deepEqual(JSON.parse(ok(['get', 'hero.size', '--json'])), [{ path: 'hero.size', value: 60, default: 40 }]);
  });

  test('set: writes the file when no page is running, and reports old → new', () => {
    assert.equal(ok(['set', 'hero.size', '72']), 'hero.size 60 → 72\n');
    const hero = file('hero');
    assert.equal(hero.values.size, 72);
    assert.equal(hero.defaults.size, 40, 'the default is untouched');
    assert.equal(hero.declared.label, 'Hero', 'the rest of the file is kept');
    assert.equal(hero.structure.controls.size.label, '大小', 'Sections, labels and hints are kept');
    assert.ok(fileText('hero').endsWith('}\n') && fileText('hero').includes('\n  "values": {'), 'pretty JSON with a trailing newline');
    assert.deepEqual(fs.readdirSync(works).sort(), ['backdrop.json', 'hero.json', 'legacy.json'], 'no temporary file is left');
  });

  test('set: several values at once, each parsed for its control', () => {
    const out = ok(['set', 'hero.visible', 'false', 'hero.mode', 'c', 'hero.tint', 'oklch(0.7 0.1 200)', 'hero.title', '123', 'hero.gap', '12']);
    assert.equal(out, [
      'hero.visible true → false',
      'hero.mode "b" → "c"',
      'hero.tint "#ff0000" → "oklch(0.7 0.1 200)"',
      'hero.title "你好" → "123"',
      'hero.gap 8 → 12',
      '',
    ].join('\n'));
    const { values } = file('hero');
    assert.deepEqual([values.visible, values.mode, values.tint, values.title, values.gap], [false, 'c', 'oklch(0.7 0.1 200)', '123', 12]);
  });

  test('set: a slider value off its step is rounded, and says so; an equal value is reported unchanged', () => {
    assert.equal(ok(['set', 'hero.size', '72.4']), 'hero.size 72 → 72.5 (rounded to step 0.5)\n');
    assert.equal(ok(['set', 'hero.size', '72.5']), 'hero.size = 72.5 (unchanged)\n');
  });

  test('set: transitions take JSON; a position is set one value at a time', () => {
    assert.equal(ok(['set', 'hero.originX', '0.5']), 'hero.originX 0 → 0.5\n');
    assert.equal(ok(['set', 'hero.enter', '{"type":"easing","duration":0.4,"ease":[0.2,0,0,1]}']),
      'hero.enter {"type":"spring","visualDuration":0.3,"bounce":0.2} → {"type":"easing","duration":0.4,"ease":[0.2,0,0,1]}\n');
    assert.equal(file('hero').values.originX, 0.5);
    // The XY pad's "x,y" (#56) is no value of anything any more.
    fails(['set', 'hero.originX', '0.5,-0.2'], 'error: hero.originX expects a number, got "0.5,-0.2"');
  });

  test('set: a Subject with no declaration yet checks the type against its default', () => {
    assert.equal(ok(['set', 'legacy.speed', '3']), 'legacy.speed 2 → 3\n');
    fails(['set', 'legacy.loop', 'maybe'], 'error: legacy.loop expects true or false, got "maybe"');
  });

  test('set: out of range, wrong type, unknown key: refused with one actionable line, nothing written', () => {
    fails(['set', 'hero.size', '120'], 'error: hero.size: 120 is outside 0..100');
    fails(['set', 'hero.size', 'big'], 'error: hero.size expects a number, got "big"');
    fails(['set', 'hero.visible', 'yes'], 'error: hero.visible expects true or false, got "yes"');
    fails(['set', 'hero.mode', 'd'], 'error: hero.mode: "d" is not an option (a, b, c)');
    fails(['set', 'hero.tint', 'bluish'], 'error: hero.tint: "bluish" is not a color (use #rrggbb, rgb(), hsl() or oklch())');
    fails(['set', 'hero.originX', '2'], 'error: hero.originX: 2 is outside -1..1');
    fails(['set', 'hero.enter', 'fast'], 'error: hero.enter expects a transition as JSON, e.g. {"type":"spring","visualDuration":0.3,"bounce":0.2}');
    fails(['set', 'hero.sise', '3'], 'error: hero has no control "sise"; did you mean hero.size?');
    fails(['set', 'hero.zzz', '3'], 'error: hero has no control "zzz" (see: mallestudio list hero)');
    fails(['set', 'heor.size', '3'], 'error: no Subject "heor"; did you mean hero?');
    fails(['set', 'zzz.size', '3'], 'error: no Subject "zzz" (Subjects: backdrop, hero, legacy)');
    fails(['set', 'hero', '3'], 'error: "hero" is a Subject; name a control, e.g. hero.size');
    fails(['get', 'hero.sise'], 'error: hero has no control "sise"; did you mean hero.size?');
    // All or nothing: a bad pair stops the good one too.
    fails(['set', 'hero.size', '10', 'hero.size', '120'], 'error: hero.size: 120 is outside 0..100');
    fails(['set', 'hero.size'], 'error: hero.size has no value; usage: mallestudio set <subject.control> <value> [<subject.control> <value>...]', 2);
  });

  test('set: an exact label changes only the named Subject and reports the control key', () => {
    ok(['label', 'backdrop.blur', '大小']);
    const hero = fileText('hero');
    assert.equal(ok(['set', 'backdrop:大小', '14']), 'backdrop.blur 4 → 14\n');
    assert.equal(file('backdrop').values.blur, 14);
    assert.equal(file('backdrop').defaults.blur, 4);
    assert.equal(fileText('hero'), hero);
  });

  test('set: labels with spaces and punctuation mix with keys and keep canonical JSON paths', () => {
    fs.writeFileSync(path.join(works, 'alt.json'), JSON.stringify({ values: { 'ink:visible': false } }));
    ok(['label', 'hero.tint', 'Ink: A.B']);
    fails(['set', 'hero:ink: A.B', '#224466'], 'error: hero has no control labelled "ink: A.B" (see: mallestudio list hero)');
    fails(['set', 'hero:tint', '#224466'], 'error: hero has no control labelled "tint" (see: mallestudio list hero)');
    const out = ok(['set', 'hero:Ink: A.B', '#224466', 'alt.ink:visible', 'true', '--json']);
    assert.deepEqual(JSON.parse(out), [
      { path: 'hero.tint', from: 'oklch(0.7 0.1 200)', to: '#224466' },
      { path: 'alt.ink:visible', from: false, to: true },
    ]);
    assert.equal(file('hero').values.tint, '#224466');
    assert.equal(file('alt').values['ink:visible'], true);
  });

  test('set: addressing a control twice cannot report a value the file never held', () => {
    const equivalent = '{"duration":0.4,"ease":[0.2,0,0,1],"type":"easing"}';
    const both = JSON.parse(ok(['set', 'hero.enter', JSON.stringify(file('hero').values.enter), 'hero:入场', equivalent, '--json']));
    assert.equal(both.length, 1, 'object field order is irrelevant for duplicate values');
    fails(['set', 'backdrop.blur', '6', 'hero:大小', '72', 'hero.size', '60'], 'error: conflicting values for hero.size; give one value per control');
    fails(['set', 'hero.size', '72', 'hero:大小', '60', '--json'], 'error: conflicting values for hero.size; give one value per control');
    const same = JSON.parse(ok(['set', 'hero.size', '72', 'hero:大小', '72.0', '--json']));
    assert.equal(same.length, 1);
    assert.equal(same[0].path, 'hero.size');
    assert.equal(same[0].to, file('hero').values.size);
  });

  test('set: a duplicate label in one Subject lists the keys and cancels the whole command', () => {
    ok(['label', 'hero.gap', '大小']);
    fails(['set', 'backdrop.blur', '6', 'hero:大小', '16'], 'error: hero has multiple controls labelled "大小" (use a key: hero.size, hero.gap)');
  });

  test('set: a retired label explains why the value cannot be changed', () => {
    fs.writeFileSync(path.join(works, 'old.json'), JSON.stringify({
      values: {}, retired: { size: { value: 70, default: 40 } }, structure: { controls: { size: { label: '大小' } } },
    }));
    fails(['set', 'old:大小', '14'], 'error: old has only retired values labelled "大小" (see: mallestudio list old)');
  });

  test('set: value names follow the same lock as keys, including refusals', () => {
    fs.copyFileSync(path.join(root, 'scripts/fixtures/cli-save/dialstudio/works/default/paired.json'), path.join(works, 'paired.json'));
    assert.equal(ok(['set', 'paired:左', '18']), 'paired.spaceLeft 24 → 18 (locked: paired.spaceRight too)\n');
    assert.deepEqual(file('paired').values, { spaceLeft: 18, spaceRight: 18, spacing: true });
    fails(['set', 'paired:左', '12', 'paired.spaceRight', '16'],
      'error: paired.spacing is locked, so paired.spaceLeft and paired.spaceRight stay equal; give them one value, or unlock first: mallestudio set paired.spacing unlocked');
  });

  test('the existing forms still work: --help lists the subcommands, and `-- <command>` runs it', () => {
    const help = ok(['--help']);
    assert.match(help, /mallestudio set .*<subject:label>/);
    for (const form of ['mallestudio list', 'mallestudio get', 'mallestudio set', 'mallestudio [--no-save]']) assert.ok(help.includes(form), `--help mentions ${form}`);
    const wrapped = run(['--no-save', '--', process.execPath, '-e', 'process.exit(3)']);
    assert.equal(wrapped.code, 3, 'the wrapped command runs and its exit code passes through');
  });

  test('list: -- can be a filter followed by JSON and project options', () => {
    assert.equal(ok(['list', '--', '--json', '--root=.']), ok(['list', '--json', '--']));
  });

  test('set: literal -- leaves the following JSON and Work options intact', () => {
    const night = path.join(project, 'dialstudio/works/night');
    fs.mkdirSync(night);
    fs.copyFileSync(path.join(works, 'hero.json'), path.join(night, 'hero.json'));
    listWorks(project, 'default', 'night');
    const before = fileText('hero');
    const previous = file('hero').values.title;
    const selected = ok(['set', 'hero.title', '--', '--work=night']);
    const after = fileText('hero');
    const title = JSON.parse(fs.readFileSync(path.join(night, 'hero.json'), 'utf8')).values.title;
    const json = ok(['set', 'hero.title', '--', '--json']);
    assert.deepEqual({ selected, title, json, current: file('hero').values.title }, {
      selected: `hero.title ${JSON.stringify(previous)} → "--"\n`, title: '--',
      json: JSON.stringify([{ path: 'hero.title', from: previous, to: '--' }]) + '\n', current: '--',
    });
    assert.equal(after, before);
    const other = path.join(scratch, 'other');
    fs.cpSync(path.join(root, 'scripts/fixtures/cli-project'), other, { recursive: true });
    const unchanged = fileText('hero');
    ok(['set', 'hero.title', '--', '--root=../other']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(other, 'dialstudio/works/default/hero.json'), 'utf8')).values.title, '--');
    assert.equal(fileText('hero'), unchanged);
  });

  console.log(`✓ ${passed} command-line tests passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
