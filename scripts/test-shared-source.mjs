// Two real writers in different Works can both finish scanning the same source
// before either publishes it. Pause Add after its last check, at the source rename.
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const cli = path.resolve(import.meta.dirname, '../dist/writer/cli.js');
const host = new URL('../dist/host/index.js', import.meta.url).href;
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-source-')));

function fixture() {
  const cwd = fs.mkdtempSync(path.join(scratch, 'project-'));
  const studio = path.join(cwd, 'dialstudio');
  const work = id => path.join(studio, 'works', id);
  const read = file => fs.readFileSync(path.join(cwd, file), 'utf8');
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/cli-add'), cwd, { recursive: true });
  fs.cpSync(work('default'), work('night'), { recursive: true });
  fs.writeFileSync(path.join(studio, 'studio.json'), JSON.stringify({
    works: ['default', 'night'].map(id => ({ id, title: id, url: '/' })),
  }));
  return { cwd, work, read };
}

try {
  const pause = path.join(scratch, 'pause.cjs');
  fs.writeFileSync(pause, `
    const fs = require('node:fs');
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (to.endsWith('App.tsx')) {
        fs.writeFileSync('ready', '');
        const deadline = Date.now() + 10000;
        const wait = new Int32Array(new SharedArrayBuffer(4));
        while (!fs.existsSync('resume')) {
          if (Date.now() > deadline) throw new Error('second writer did not run');
          Atomics.wait(wait, 0, 0, 2);
        }
      }
      return rename(from, to);
    };
  `);
  // Release Add when the contender drops its marker to retry, or after it
  // finishes if the two writers failed to take a common guard.
  const resume = path.join(scratch, 'resume.cjs');
  fs.writeFileSync(resume, `
    const fs = require('node:fs');
    const remove = fs.rmdirSync;
    fs.rmdirSync = (dir, ...args) => {
      remove(dir, ...args);
      if (dir.includes('.dialstudio-publish-')) fs.writeFileSync('resume', '');
    };
  `);

  for (const command of ['copy', 'add', 'save', 'server Save']) {
    await test(`cross-Work ${command} refuses stale source without publishing a partial edit`, async () => {
      const { cwd, work, read } = fixture();
      const first = promisify(execFile)(process.execPath, ['--require', pause, cli,
        'add', 'card.pad', 'slider', '8', '0', '32', '--label', '内边距'], { cwd });
      const run = (...args) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 10000 });
      let second;
      try {
        const deadline = Date.now() + 10000;
        while (!fs.existsSync(path.join(cwd, 'ready'))) {
          if (Date.now() > deadline) assert.fail('Add did not reach its source rename');
          await delay(5);
        }
        // Value-only operations in another Work must finish even while Add is paused.
        const set = run(cli, 'set', 'hero.size', '75', '--work=night');
        assert.equal(set.status, 0, set.stderr);
        const args = {
          copy: [cli, 'copy', 'hero', 'shadow', '--label', 'Shadow', '--work=night'],
          add: [cli, 'add', 'hero.gap', 'slider', '5', '0', '20', '--label', '间距', '--work=night'],
          save: [cli, 'save', 'hero', '--work=night', '--json'],
          'server Save': ['--input-type=module', '-e', `
            import { createFsHost, saveRequest } from '${host}';
            const reply = await saveRequest({
              kind: 'panel', name: 'Hero', id: 'hero', defaults: { size: 40 },
              edits: [{ path: 'size', value: 75, expected: 40, control: { type: 'slider', min: 0, max: 100, step: 1 } }],
            }, createFsHost(process.cwd()), console);
            console.log(JSON.stringify(reply));
          `],
        };
        second = run('--require', resume, ...args[command]);
      } finally {
        fs.writeFileSync(path.join(cwd, 'resume'), '');
        await first;
      }
      const source = read('src/App.tsx');
      assert.match(source, /pad: \[8, 0, 32\]/);
      assert.equal(JSON.parse(read('dialstudio/works/default/card.json')).values.pad, 8);
      if (command === 'server Save') {
        assert.equal(second.status, 0, second.stderr);
        const reply = JSON.parse(second.stdout.trim().split('\n').at(-1));
        assert.equal(reply.results[0].status, 'skipped');
        assert.match(reply.results[0].reason, /App\.tsx.*changed on disk/);
      } else {
        assert.equal(second.status, 1, second.stdout + second.stderr + '\n' + source);
        assert.match(second.stdout + second.stderr, /App\.tsx.*changed on disk/);
      }
      assert.doesNotMatch(source, /gap:|shadow|size: \[75/);
      assert.deepEqual(fs.readdirSync(work('night')).sort(), ['backdrop.json', 'hero.json']);
      const hero = JSON.parse(read('dialstudio/works/night/hero.json'));
      assert.deepEqual(hero.values, { size: 75 });
      assert.deepEqual(hero.defaults, { size: 40 });
      assert.deepEqual(fs.readdirSync(cwd, { recursive: true }).filter(name => /\.dialstudio-publish-|\.tmp$/.test(name)), []);
    });
  }

  await test('Save checks the declaring module even when only an imported config changes', () => {
    const { cwd, work, read } = fixture();
    const title = JSON.parse(read('dialstudio/works/default/hero.json'));
    title.declared.label = 'Title';
    fs.writeFileSync(path.join(work('default'), 'title.json'), JSON.stringify(title));
    const before = read('src/config.ts');
    const redirect = path.join(scratch, 'redirect.cjs');
    fs.writeFileSync(redirect, `
      const fs = require('node:fs');
      const write = fs.writeFileSync;
      fs.writeFileSync = (file, ...args) => {
        write(file, ...args);
        if (file.endsWith('.tmp')) {
          const source = fs.readFileSync('src/Title.tsx', 'utf8');
          write('src/Title.tsx', source.replace('./config', './other'));
        }
      };
    `);
    const save = spawnSync(process.execPath, ['--require', redirect, cli, 'save', 'title'], { cwd, encoding: 'utf8' });
    assert.equal(save.status, 1, save.stdout + save.stderr);
    assert.match(save.stdout, /Title\.tsx.*changed on disk/);
    assert.equal(read('src/config.ts'), before);
    assert.equal(JSON.parse(read('dialstudio/works/default/title.json')).defaults.size, 40);
  });

  await test('Save keeps the baseline of a config parsed through an import', () => {
    const { cwd, work, read } = fixture();
    const title = JSON.parse(read('dialstudio/works/default/hero.json'));
    title.declared.label = 'Title';
    fs.writeFileSync(path.join(work('default'), 'title.json'), JSON.stringify(title));
    // Save reads the import in Title.tsx before it visits config.ts as a
    // candidate. Let a real Add complete between those two reads.
    const inject = path.join(scratch, 'add.cjs');
    fs.writeFileSync(inject, `
      const fs = require('node:fs');
      const read = fs.readFileSync;
      let added = false;
      fs.readFileSync = (file, ...args) => {
        const text = read(file, ...args);
        if (!added && String(file).endsWith('config.ts')) {
          added = true;
          require('node:child_process').execFileSync(process.execPath,
            [process.argv[1], 'add', 'title.gap', 'slider', '5', '0', '20', '--label', '间距', '--work=night']);
        }
        return text;
      };
    `);
    const save = spawnSync(process.execPath, ['--require', inject, cli, 'save', 'title'], { cwd, encoding: 'utf8' });
    assert.equal(save.status, 1, save.stdout + save.stderr);
    assert.match(save.stdout, /config\.ts.*changed on disk/);
    assert.match(read('src/config.ts'), /gap: \[5, 0, 20\]/);
    assert.equal(JSON.parse(read('dialstudio/works/default/title.json')).defaults.size, 40);
  });
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
