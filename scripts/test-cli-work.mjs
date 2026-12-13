// One project and shared source, with different current values for the same Subject.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cli = path.resolve(import.meta.dirname, '../dist/writer/cli.js');
const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-cli-work-')));
const studio = path.join(project, 'dialstudio');
const folder = id => path.join(studio, 'works', id);
const manifest = (...ids) => fs.writeFileSync(path.join(studio, 'studio.json'), JSON.stringify({
  works: ids.map(id => ({ id, title: id, url: '/pages/scene.html' })),
}));
const read = file => fs.readFileSync(file, 'utf8');
const file = (id, key = 'backdrop') => path.join(folder(id), key + '.json');
const subject = (key = 'backdrop') => JSON.parse(read(file('Night', key)));
const source = () => read(path.join(project, 'src/scene.js'));
const snapshot = dir => fs.readdirSync(dir, { recursive: true }).sort().map(name => {
  const full = path.join(dir, name);
  const stat = fs.lstatSync(full);
  return [name, stat.isSymbolicLink() ? fs.readlinkSync(full) : stat.isFile() ? read(full) : null];
});
function run(args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: path.join(project, 'src'), encoding: 'utf8' });
}
function ok(...args) {
  const result = run(args);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  return result.stdout;
}
function refuse(args, reason, status = 1) {
  const before = snapshot(project);
  const result = run(args);
  assert.equal(result.status, status, result.stdout + result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, reason);
  assert.deepEqual(snapshot(project), before, args.join(' '));
}

try {
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/cli-add'), project, { recursive: true });
  const original = snapshot(folder('default'));
  fs.mkdirSync(folder('Night'));
  const scene = JSON.parse(read(file('default')));
  scene.values.blur = 8;
  scene.retired = { old: { value: 6, default: 1, control: { type: 'slider', min: 0, max: 20 } } };
  fs.writeFileSync(file('Night'), JSON.stringify(scene));
  const get = ['get', 'backdrop.blur'];
  const set = ['set', 'backdrop.blur', '9'];
  assert.equal(ok(...get, '--work=default'), ok(...get));
  refuse([...set, '--work', 'Night'], /Work.*Night/);
  manifest('Night', 'default');
  assert.equal(ok(...get), 'backdrop.blur = 4 (default)\n');
  assert.deepEqual(JSON.parse(ok('get', '--work', 'Night', 'backdrop.blur', '--root=..', '--json')),
    [{ path: 'backdrop.blur', value: 8, default: 4 }]);
  assert.deepEqual(JSON.parse(ok('list', '--work=Night', '--json')).subjects.map(s => s.key), ['backdrop']);
  refuse(['get', 'hero.size', '--work=Night'], /no Subject "hero"/);
  assert.deepEqual(JSON.parse(ok(...set, '--work=Night', '--json')), [{ path: 'backdrop.blur', from: 8, to: 9 }]);
  assert.equal(subject().defaults.blur, 4);
  console.log('✓ No manifest keeps default. Both Work flag forms scope reads, edits and missing-Subject discovery');

  for (const id of ['night', 'NIGHT', 'Night.json', '../default', 'missing']) refuse([...set, '--work', id], /Work/);
  for (const flags of [['--work'], ['--work='], ['--work', '--json'], ['--work=Night', '--work', 'default']]) {
    refuse([...set, ...flags], /--work/, 2);
  }
  for (const flags of [['--work', 'default'], ['--work=Night']]) {
    refuse(['batch', '--work=Night', JSON.stringify([set, [...get, ...flags]])], /step 2: .*--work.*batch itself/, 2);
  }
  manifest('Night');
  refuse(set, /--work.*Night/, 2);
  refuse([...set, '--work=default'], /Work.*default/);
  refuse(['add', 'backdrop.pattern', 'slider', '0', '0', '100', '--label', '图案'], /--work/, 2);
  const night = ['--work', 'Night'];
  const batch = (...steps) => ['batch', '--json', ...night, JSON.stringify(steps)];
  refuse(batch(['set', 'backdrop.blur', '10'], ['get', 'hero.size']), /step 2.*no Subject/);
  assert.deepEqual(JSON.parse(ok(...batch(['set', 'backdrop.blur', '10'], get))), [
    [{ path: 'backdrop.blur', from: 9, to: 10 }], [{ path: 'backdrop.blur', value: 10, default: 4 }],
  ]);
  console.log('✓ Work selection is exact, required without default, and applies to the entire batch');

  ok('label', 'backdrop.blur', '模糊', ...night);
  ok('hint', 'backdrop.blur', '调整背景', ...night);
  ok('move', 'backdrop.blur', '--section', '布局', ...night);
  ok('section', 'backdrop', '布局', '--rename', '背景', ...night);
  ok('archive', 'backdrop', ...night);
  assert.equal(subject().structure.archived, true);
  ok('restore', 'backdrop', ...night);
  const [listed] = JSON.parse(ok('get', 'backdrop', ...night, '--json'));
  assert.equal(listed.archived, false);
  assert.equal(listed.controls[0].label, '模糊');
  assert.equal(listed.controls[0].hint, '调整背景');
  assert.equal(listed.controls[0].section, '背景');
  ok('discard', 'backdrop.old', ...night);
  assert.equal(subject().retired, undefined);
  ok('add', 'backdrop.pattern', 'slider', '42', '0', '100', '--label', '图案', ...night);
  ok('set', 'backdrop.pattern', '51', ...night);
  assert.equal(subject().defaults.pattern, 42);
  assert.match(source(), /pattern: \[42, 0, 100\]/);
  const [report] = JSON.parse(ok('save', '--all', ...night, '--json'));
  assert.deepEqual(report.saved.map(item => item.path).sort(), ['backdrop.blur', 'backdrop.pattern']);
  assert.deepEqual(subject().defaults, subject().values);
  assert.match(source(), /pattern: \[51, 0, 100\]/);
  ok('copy', 'backdrop', 'shadow', '--label', 'Shadow', ...night);
  assert.deepEqual(subject('shadow').values, subject().values);
  ok('add', 'light', '--beside', 'backdrop', '--label', 'Light', ...night);
  assert.equal(subject('light').declared.label, 'Light');
  assert.match(source(), /id: 'light'/);
  assert.deepEqual(snapshot(folder('default')), original);
  console.log('✓ Organizing, archiving, discarding, adding, copying and saving leave default untouched');

  // Change the real Subject between staging and the final check, as in test-cli-batch.
  const edit = path.join(project, 'edit.cjs');
  const dragged = subject();
  dragged.values.blur = 8;
  fs.writeFileSync(edit, `
    const fs = require('node:fs');
    const write = fs.writeFileSync;
    fs.writeFileSync = (name, ...args) => {
      write(name, ...args);
      if (name.endsWith('.tmp')) write('dialstudio/works/Night/backdrop.json', JSON.stringify(${JSON.stringify(dragged)}));
    };
  `);
  const conflict = spawnSync(process.execPath, ['--require', edit, cli, ...set, ...night], { cwd: project, encoding: 'utf8' });
  assert.equal(conflict.status, 1, conflict.stdout + conflict.stderr);
  assert.match(conflict.stderr, /dialstudio\/works\/Night\/backdrop\.json changed while/);
  assert.deepEqual(subject(), dragged);
  assert.deepEqual(snapshot(folder('default')), original);
  console.log('✓ Concurrent edits are preserved and the conflict names the selected Work');

  // A Work selected in a manifest must stay listed through the last staged file.
  for (const [id, args] of [['Night', set], ['Night', ['archive', 'backdrop']],
    ['Night', ['add', 'backdrop.glow', 'slider', '1', '0', '5', '--label', '光晕']],
    ['default', ['set', 'backdrop.blur', '9']]]) {
    manifest('Night', 'default');
    fs.writeFileSync(edit, `
      const fs = require('node:fs');
      const write = fs.writeFileSync;
      fs.writeFileSync = (file, ...args) => {
        write(file, ...args);
        if (file.endsWith('.tmp')) fs.rmSync('dialstudio/studio.json', { force: true });
      };
    `);
    const before = snapshot(project);
    const result = spawnSync(process.execPath, ['--require', edit, cli, ...args, '--work', id], { cwd: project, encoding: 'utf8' });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /Work|studio\.json/);
    manifest('Night', 'default');
    assert.deepEqual(snapshot(project), before);
  }
  console.log('✓ A manifest removed during staging cannot turn a named command into a legacy write');

  fs.symlinkSync(file('default'), file('Night', 'linked'));
  refuse(['set', 'linked.blur', '12', ...night], /symlink/);
  assert.equal(ok(...get, ...night), 'backdrop.blur = 8 (default 10)\n', 'a named read skips unrelated Subjects');
  fs.symlinkSync(folder('default'), folder('alias'));
  manifest('alias');
  refuse([...set, '--work=alias'], /symlink/);
  manifest();
  refuse(set, /studio\.json/);
  fs.writeFileSync(path.join(studio, 'studio.json'), '{');
  refuse(set, /studio\.json/);
  console.log('✓ Unsafe paths and invalid or empty manifests cannot redirect a write to default');

  // The nested project has only a manifest and source files. Its first add
  // must use that source and create only the named Work's directory.
  const nested = path.join(project, 'src/dialstudio');
  fs.mkdirSync(nested);
  fs.writeFileSync(path.join(nested, 'studio.json'), JSON.stringify({
    works: [{ id: 'fresh', title: 'Fresh', url: '/' }],
  }));
  assert.deepEqual(JSON.parse(ok('list', '--work=fresh', '--json')), { subjects: [] });
  assert.equal(fs.existsSync(path.join(nested, 'works')), false);
  ok('add', 'backdrop.fade', 'slider', '1', '0', '10', '--label', '渐隐', '--work=fresh');
  assert.deepEqual(fs.readdirSync(path.join(nested, 'works')), ['fresh']);
  assert.deepEqual(JSON.parse(read(path.join(nested, 'works/fresh/backdrop.json'))).values, { fade: 1 });
  assert.deepEqual(snapshot(folder('default')), original);
  console.log('✓ A manifest establishes the project before its first Subject file exists');
} finally {
  fs.rmSync(project, { recursive: true, force: true });
}
