// One coordinated request (#31). Check the published CLI against the same commands run individually.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cli = path.resolve(import.meta.dirname, '../dist/writer/cli.js');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-batch-'));
const works = 'dialstudio/works/default';
function fixture() {
  const dir = fs.mkdtempSync(path.join(scratch, 'project-'));
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/cli-project'), dir, { recursive: true });
  return dir;
}
function run(cwd, ...args) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
  return { status, stdout, stderr };
}
function ok(cwd, ...args) {
  const { status, stdout, stderr } = run(cwd, ...args);
  assert.equal(status, 0, stderr);
  assert.equal(stderr, '');
  return stdout;
}
function files(dir) {
  const from = path.join(dir, works);
  return Object.fromEntries(fs.readdirSync(from).sort().map(name => [name, fs.readFileSync(path.join(from, name), 'utf8')]));
}

try {
  const commands = [
    ['label', 'hero.size', '字号'],
    ['set', 'hero:字号', '72', 'backdrop.blur', '6'],
    ['move', 'hero.size', 'title', '--section', '文字'],
    ['hint', 'hero.size', 'Use 0 for a test'],
    ['section', 'hero', '文字', '--before', '布局', '--collapsed'],
    ['get', 'hero.size'],
    ['list', '文字'],
  ];
  const expected = fixture();
  const replies = commands.map(args => ok(expected, ...args));
  const project = fixture();
  assert.equal(ok(project, 'batch', JSON.stringify(commands)), replies.join(''));
  assert.deepEqual(files(project), files(expected));
  assert.equal(fs.statSync(path.join(project, works, 'hero.json')).mtimeMs,
    fs.statSync(path.join(project, works, 'backdrop.json')).mtimeMs);
  console.log('✓ A batch observes its earlier edits and matches individual replies and final files');

  const jsonProject = fixture();
  const individual = fixture();
  assert.deepEqual(JSON.parse(ok(scratch, 'batch', '--root', jsonProject, '--json', JSON.stringify(commands))),
    commands.map(args => JSON.parse(ok(individual, ...args, '--json'))));
  assert.deepEqual(files(jsonProject), files(expected));
  const original = files(project);
  function refused(input, code, reason) {
    const result = run(project, 'batch', input);
    assert.equal(result.status, code, result.stderr);
    assert.equal(result.stdout, '', 'no premature success');
    assert.match(result.stderr, reason);
    assert.deepEqual(files(project), original, 'no partial edits, even to another Subject');
  }
  const staged = [['set', 'backdrop.blur', '12'], ['label', 'hero.title', '主标题']];
  refused(JSON.stringify([...staged, ['set', 'hero.gap', '999']]), 1, /step 3: .*outside 0\.\.32/);
  refused(JSON.stringify([...staged, ['move', 'hero.originX', '--section', '文字']]), 1, /step 3: .*pair/);
  refused(JSON.stringify([...staged, ['get', 'hero.unknown']]), 1, /step 3: .*unknown/);
  for (const args of [['save', 'hero'], ['batch', '[]'], ['discard', 'hero'], ['--', 'echo'], ['add'], ['init']]) {
    refused(JSON.stringify([...staged, args]), 2, /step 3: batch accepts only/);
  }
  for (const args of [['list', '--json'], ['set', '--root=elsewhere']]) {
    refused(JSON.stringify([...staged, args]), 2, /step 3: .*on batch itself/);
  }
  for (const invalid of ['null', '[]', '{}', '[[', '"list"']) refused(invalid, 2, /JSON array/);
  for (const invalid of [null, [], [1], ['set', 'hero.gap', 0]]) {
    refused(JSON.stringify([...staged, invalid]), 2, /step 3: .*array of strings/);
  }
  console.log('✓ JSON replies match. Malformed or unsafe steps reject the entire request');

  const paired = path.join(project, works, 'paired.json');
  fs.copyFileSync(path.join(import.meta.dirname, 'fixtures/cli-save', works, 'paired.json'), paired);
  const pairs = [['set', 'paired:左', '18'], ['get', 'paired.spaceRight'], ['set', 'paired.spaceRight', '24']];
  const previous = fs.statSync(paired, { bigint: true });
  assert.match(ok(project, 'batch', JSON.stringify(pairs)), /paired.spaceRight = 18/);
  assert.equal(fs.statSync(paired, { bigint: true }).ino, previous.ino, 'a net no-op does not replace a file');
  assert.equal(fs.statSync(paired, { bigint: true }).mtimeNs, previous.mtimeNs);
  console.log('✓ Paired values follow their lock across steps. A net no-op keeps the file untouched');

  const old = path.join(project, works, 'legacy.json');
  const heroPath = path.join(project, works, 'hero.json');
  const previousHero = fs.statSync(heroPath, { bigint: true });
  ok(project, 'batch', JSON.stringify([
    ['set', 'hero.enter', '{"type":"spring","bounce":0.4}'],
    ['set', 'hero.enter', '{"bounce":0.2,"type":"spring","visualDuration":0.3}'],
  ]));
  assert.equal(fs.statSync(heroPath, { bigint: true }).ino, previousHero.ino, 'restoring a Transition in another key order is a no-op');
  const legacy = fs.statSync(old, { bigint: true });
  ok(project, 'batch', JSON.stringify([['hint', 'legacy.speed', 'Temporary'], ['hint', 'legacy.speed']]));
  assert.equal(fs.statSync(old, { bigint: true }).ino, legacy.ino, 'a temporary hint must not create an empty structure');
  assert.equal(fs.statSync(old, { bigint: true }).mtimeNs, legacy.mtimeNs);
  assert.deepEqual(JSON.parse(fs.readFileSync(old, 'utf8')), JSON.parse(original['legacy.json']));
  console.log('✓ A structural no-op preserves the original file even before a page has declared its controls');

  // Emulate the page changing its own file as the CLI writes a pending batch to temporary files.
  const concurrent = fixture();
  const inject = path.join(scratch, 'page.cjs');
  fs.writeFileSync(inject, `
    const fs = require('node:fs');
    const write = fs.writeFileSync;
    fs.writeFileSync = function (file, ...args) {
      const result = write(file, ...args);
      if (String(file).endsWith('.tmp')) {
        const other = '${works}/hero.json';
        const live = JSON.parse(fs.readFileSync(other, 'utf8'));
        live.values.gap = 18;
        write(other, JSON.stringify(live));
      }
      return result;
    };
  `);
  const live = files(concurrent);
  const hero = JSON.parse(live['hero.json']);
  hero.values.gap = 18;
  live['hero.json'] = JSON.stringify(hero);
  const changed = spawnSync(process.execPath, ['--require', inject, cli, 'batch', JSON.stringify(staged)], {
    cwd: concurrent, encoding: 'utf8',
  });
  assert.equal(changed.status, 1, 'refuse concurrent page edits');
  assert.match(changed.stderr, /hero.json changed while/);
  assert.deepEqual(files(concurrent), live, 'preserve the page edit, leave no temporary or partially written files');
  console.log('✓ A page edit during staging aborts publication of the whole batch');

  const audit = path.join(scratch, 'audit-reads.cjs');
  fs.writeFileSync(audit, `
    const fs = require('node:fs');
    const path = require('node:path');
    const read = fs.readFileSync;
    fs.readFileSync = function (file, ...args) {
      if (typeof file === 'string' && path.dirname(file) === path.resolve('${works}')) {
        fs.appendFileSync('reads', path.basename(file) + '\\n');
      }
      return read(file, ...args);
    };
  `);
  const inspected = fixture();
  function readBy(steps) {
    fs.writeFileSync(path.join(inspected, 'reads'), '');
    const result = spawnSync(process.execPath, ['--require', audit, cli, 'batch', JSON.stringify(steps)], { cwd: inspected, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return [...new Set(fs.readFileSync(path.join(inspected, 'reads'), 'utf8').trim().split('\n'))].sort();
  }
  assert.deepEqual(readBy([['label', '--brief', 'hero.size', '字号'], ['set', 'hero:字号', '70'], ['get', 'backdrop.blur']]),
    ['backdrop.json', 'hero.json']);
  assert.deepEqual(readBy([['get', 'hero.size'], ['list', '--brief']]), ['backdrop.json', 'hero.json', 'legacy.json']);
  console.log('✓ Named steps load only their Subjects. A search still sees the whole project');
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
