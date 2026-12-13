// Two real writers in different Works can both finish scanning the same source
// before either publishes it. Pause Add after its last check, at the source rename.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { duringPublication } from './lib/paused-publication.mjs';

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

function titleFixture() {
  const project = fixture();
  const title = JSON.parse(project.read('dialstudio/works/default/hero.json'));
  title.declared.label = 'Title';
  fs.writeFileSync(path.join(project.work('default'), 'title.json'), JSON.stringify(title));
  return project;
}

try {
  // Release Add when the contender drops its marker to retry, or after it
  // finishes if the two writers failed to take a common guard.
  const resume = path.join(scratch, 'resume.cjs');
  fs.writeFileSync(resume, `
    const fs = require('node:fs');
    const remove = fs.rmdirSync;
    fs.rmdirSync = (dir, ...args) => {
      remove(dir, ...args);
      if (dir.includes('.dialstudio-publish-')) fs.writeFileSync('.resume-rename', '');
    };
  `);

  const commands = ['copy', 'add', 'save', 'server Save'];
  const locations = ['src/App.tsx', 'dialstudio/works/default/App.tsx'];
  for (const [module, command] of locations.flatMap(file => commands.map(name => [file, name]))) {
    await test(`cross-Work ${command} refuses stale ${module} without publishing a partial edit`, async () => {
      const { cwd, work, read } = fixture();
      if (module !== 'src/App.tsx') fs.renameSync(path.join(cwd, 'src/App.tsx'), path.join(cwd, module));
      const run = (...args) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 10000 });
      const add = ['add', 'card.pad', 'slider', '8', '0', '32', '--label', '内边距'];
      const second = await duringPublication(cwd, module, add, () => {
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
        return run('--require', resume, ...args[command]);
      });
      const source = read(module);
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

  await test('two Works cannot introduce the same Subject in separate empty modules', async () => {
    const { cwd, work, read } = fixture();
    const original = read('src/extra.js');
    fs.writeFileSync(path.join(cwd, 'src/second.js'), original);
    const add = ['add', 'badge', '--file', 'src/extra.js', '--label', 'Badge'];
    const other = await duringPublication(cwd, 'src/extra.js', add, () =>
      spawnSync(process.execPath, ['--require', resume, cli, 'add', 'badge', '--file', 'src/second.js',
        '--label', 'Other', '--work=night'], { cwd, encoding: 'utf8', timeout: 10000 }));
    assert.equal(other.status, 1, other.stdout + other.stderr);
    assert.match(other.stderr, /extra\.js.*changed on disk/);
    assert.match(read('src/extra.js'), /id: 'badge'/);
    assert.equal(read('src/second.js'), original);
    assert.equal(JSON.parse(read('dialstudio/works/default/badge.json')).declared.label, 'Badge');
    assert.equal(fs.existsSync(path.join(work('night'), 'badge.json')), false);
  });

  // All three redirects change which module supplies TITLE while the CLI stages
  // its edits. Only the first changes a file the source parser already read.
  for (const redirect of ['declaration', 'paths', 'extension']) {
    await test(`Save rechecks the imported config after a change to its ${redirect}`, () => {
      const { cwd, read } = titleFixture();
      const before = read('src/config.ts');
      const declaration = read('src/Title.tsx');
      const aliases = target => JSON.stringify({ compilerOptions: { paths: { '@config': [target] } } });
      const write = (file, text) => fs.writeFileSync(path.join(cwd, file), text);
      write('src/other.ts', before);
      if (redirect === 'paths') {
        write('src/Title.tsx', declaration.replace('./config', '@config'));
        write('tsconfig.json', aliases('./src/config'));
      }
      if (redirect === 'extension') fs.renameSync(path.join(cwd, 'src/config.ts'), path.join(cwd, 'src/config.js'));
      const [file, text] = {
        declaration: ['src/Title.tsx', declaration.replace('./config', './other')],
        paths: ['tsconfig.json', aliases('./src/other')],
        extension: ['src/config.ts', before],
      }[redirect];
      const inject = path.join(scratch, 'redirect.cjs');
      fs.writeFileSync(inject, `
        const fs = require('node:fs');
        const write = fs.writeFileSync;
        fs.writeFileSync = (name, ...args) => {
          write(name, ...args);
          if (name.endsWith('.tmp')) write(${JSON.stringify(file)}, ${JSON.stringify(text)});
        };
      `);
      if (redirect === 'paths') {
        const current = read('src/Title.tsx');
        const subject = read('dialstudio/works/default/title.json');
        for (const args of [['add', 'title.gap', 'slider', '5', '0', '20', '--label', '间距'],
          ['copy', 'title', 'shadow', '--label', 'Shadow']]) {
          const result = spawnSync(process.execPath, ['--require', inject, cli, ...args], { cwd, encoding: 'utf8' });
          assert.equal(result.status, 1, result.stdout + result.stderr);
          assert.match(result.stderr, /@config.*resolves differently/);
          assert.equal(read('src/Title.tsx'), current);
          assert.equal(read('dialstudio/works/default/title.json'), subject);
          assert.equal(fs.existsSync(path.join(cwd, 'dialstudio/works/default/shadow.json')), false);
          assert.equal(read('src/config.ts'), before);
          assert.equal(read('src/other.ts'), before);
          write('tsconfig.json', aliases('./src/config'));
        }
      }
      const save = spawnSync(process.execPath, ['--require', inject, cli, 'save', 'title'], { cwd, encoding: 'utf8' });
      assert.equal(save.status, 1, save.stdout + save.stderr);
      assert.match(save.stdout, redirect === 'declaration' ? /Title\.tsx.*changed on disk/ : /config.*resolves differently/);
      assert.equal(read(file), text);
      assert.equal(read(redirect === 'extension' ? 'src/config.js' : 'src/config.ts'), before);
      assert.equal(read('src/other.ts'), before);
      assert.equal(JSON.parse(read('dialstudio/works/default/title.json')).defaults.size, 40);
    });
  }

  await test('Save keeps the baseline of a config parsed through an import', () => {
    const { cwd, read } = titleFixture();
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
