// Real project paths, publication queues and command inboxes. No page needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tsImport } from 'tsx/esm/api';
import { dialstudio, heroFileText } from './lib/host-checks.mjs';

const { loadStudio, workDirectory } = await tsImport('../src/studio/manifest.ts', import.meta.url);
const { createSubjectFiles, watchReplacements } = await tsImport('../src/vite/subject-files.ts', import.meta.url);
const cli = path.resolve(import.meta.dirname, '../dist/writer/cli.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-manifest-'));
const studio = path.join(root, 'dialstudio');
const manifest = path.join(studio, 'studio.json');
const one = { id: 'one', title: 'Fold', url: '/scene.html?palette=a#fold', aspect: '16:10' };
const two = { id: 'two', title: 'Second', url: one.url };
const put = (...works) => fs.writeFileSync(manifest, JSON.stringify({ works }));
const text = size => JSON.stringify({ values: { size } });
const stop = [];
try {
  assert.deepEqual(loadStudio(root), { works: [] });
  fs.mkdirSync(studio);
  put({ ...one, title: '  Fold ', aspect: '16 : 10', ignored: true }, two);
  assert.deepEqual(loadStudio(root), { works: [one, two] });
  assert.equal(fs.existsSync(path.join(studio, 'works')), false);
  for (const id of ['../one', 'a/b', 'a\\b', ' ', '', '.hidden', 'NUL', '1', 'x'.repeat(65)]) {
    assert.throws(() => workDirectory(root, id), /id/);
  }
  for (const invalid of [
    ...['http://example.org/', '//example.org', '/\\example.org', '/%2fexample.org', '../a', '/a/../b', '/a/%2e./b',
      '/%252e%252e', '/%00', '/bad%', '/__dialstudio?url=/', '/base/%5F_dialstudio/', 'data:text/html,', null].map(url => ({ url })),
    ...['0:1', '1:0', '1', '1:-1', 'Infinity:2', '9'.repeat(400) + ':1', 2, null].map(aspect => ({ aspect })),
    { title: '  ' }, { title: 0 }, { id: 'one' }, { id: 'ONE' }, { id: 'Default' }, { id: '../two' },
  ]) {
    put(one, { ...two, ...invalid });
    assert.throws(() => loadStudio(root), /studio\.json/, JSON.stringify(invalid));
  }
  put(one, two);
  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside);
  const works = path.join(studio, 'works');
  fs.symlinkSync(outside, works);
  assert.throws(() => loadStudio(root), /symlink/);
  fs.unlinkSync(works);
  fs.mkdirSync(works);
  const a = createSubjectFiles(root, 'one');
  const b = createSubjectFiles(root, 'two');
  const file = files => path.join(files.dir, 'hero.json');
  fs.symlinkSync(outside, a.dir);
  assert.throws(() => loadStudio(root), /symlink/);
  await assert.rejects(a.write('hero', text(1), null), /symlink/);
  await assert.rejects(a.snapshot(), /symlink/);
  assert.deepEqual(fs.readdirSync(outside), []);
  fs.unlinkSync(a.dir);
  fs.mkdirSync(a.dir);
  const target = path.join(outside, 'secret.json');
  fs.writeFileSync(target, text(22));
  fs.symlinkSync(target, file(a));
  assert.deepEqual(a.read(), {});
  assert.deepEqual(await a.snapshot(), {});
  await assert.rejects(a.write('hero', text(8)), /symlink/);
  assert.equal(fs.readFileSync(target, 'utf8'), text(22));
  fs.unlinkSync(file(a));

  function listen(files) {
    const events = [];
    const watcher = watchReplacements(files, change => {
      if (change) events.push([JSON.parse(change.text).values.size, change.commandId]);
    });
    stop.push(watcher.connect());
    return events;
  }
  const first = listen(a);
  const second = listen(b);
  const otherHost = listen(createSubjectFiles(root, 'one'));
  // Keep the listeners connected before either Subject exists. Run all five
  // commands before the event loop can deliver any filesystem events.
  for (const files of [a, b]) {
    fs.mkdirSync(files.dir, { recursive: true });
    fs.writeFileSync(file(files), heroFileText({ size: 40, gap: 8 }));
  }
  for (const [files, n] of [[a, 1], [b, 2], [a, 3], [b, 4], [a, 1]]) {
    dialstudio(cli, root, 'set', 'hero.size', String(n), '--work', files.work);
  }
  await Promise.all([a.snapshot(), b.snapshot()]);
  // Wait for the other host's actual inbox notification.
  for (let i = 0; otherHost.length < 3 && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(first.map(([n]) => n), [1, 3, 1]);
  assert.deepEqual(second.map(([n]) => n), [2, 4]);
  assert.deepEqual(otherHost, first);
  assert.equal(new Set([...first, ...second].map(([, id]) => id)).size, 5);
  console.log('Studio validates Works and paths, refuses links and isolates ordered notifications per Work and host');
} finally {
  for (const close of stop) close();
  fs.rmSync(root, { recursive: true, force: true });
}
