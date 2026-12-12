// Run after npm run build. Issue #54, without a browser: the page asks for every Subject file each time its change
// channel connects, and the answer is taken like a change made elsewhere. The page's bridge (subjectBridgeCode in
// src/vite/client.ts, all hosts) runs in a sandbox with a fake channel; the server half (createSubjectFiles in
// src/vite/subject-files.ts) runs on a scratch folder.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const load = async (entry, platform) => {
  const bundled = await build({ entryPoints: [path.join(root, entry)], bundle: true, format: 'esm', write: false, platform, logLevel: 'silent' });
  return import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
};
const { subjectBridgeCode } = await load('src/vite/client.ts', 'neutral');
const { createSubjectFiles, answerSubjectSync, keepSubjectWrite, watchReplacements } = await load('src/vite/subject-files.ts', 'node');

// A busy server receives a single notification after several successful
// commands. Both running hosts must see each command, with no extra undo
// step from a duplicate event. A new connection starts at the current file.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-busy-'));
  try {
    fs.cpSync(path.join(root, 'scripts/fixtures/undo'), dir, { recursive: true });
    const set = (...args) => execFileSync(process.execPath, [path.join(root, 'dist/writer/cli.js'), 'set', ...args], { cwd: dir });
    const host = (afterChange = () => {}) => {
      const files = createSubjectFiles(dir);
      files.baseline();
      const events = [];
      const watcher = watchReplacements(files, change => {
        if (!change) return;
        const values = JSON.parse(change.text).values;
        events.push([change.subject, values.gap ?? values.padLeft, change.writtenAt]);
        afterChange(events.length);
      });
      const close = watcher.connect();
      const report = name => watcher.report(path.join(files.dir, name + '.json'));
      return { events, report, close };
    };
    const a = host();
    const b = host();
    try {
      set('hero.gap', '4');
      set('hero.gap', '15', 'box.padLeft', '30');
      set('hero.gap', '8');
      for (const listener of [a, b]) {
        listener.report('hero');
        listener.report('box');
        listener.report('hero');
        assert.deepEqual(listener.events.map(row => row.slice(0, 2)), [
          ['hero', 4], ['hero', 15], ['box', 30], ['hero', 8],
        ], 'every command reaches each host in order, even a return to the original value');
        const stamps = listener.events.map(row => row[2]);
        assert.equal(stamps[1], stamps[2]);
        assert.equal(new Set(stamps).size, 3);
      }
      set('hero.gap', '10');
    } finally {
      a.close();
      b.close();
    }
    set('hero.gap', '12');
    // No file notification at all, as when the host cannot follow a new
    // inode. A new command should still wake the connected host.
    const watch = fs.watch;
    let c;
    try {
      fs.watch = (file, ...args) => {
        if (String(file).endsWith('.json')) throw new Error('file watches unavailable');
        return watch(file, ...args);
      };
      c = host();
    } finally {
      fs.watch = watch;
    }
    try {
      c.report('hero');
      assert.deepEqual(c.events, [], 'closed sessions leave no undo history for a new page');
      set('hero.gap', '19');
      const deadline = Date.now() + 1500;
      while (!c.events.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
      assert.deepEqual(c.events.map(row => row.slice(0, 2)), [['hero', 19]], 'a command also wakes the host');
      c.report('hero');
      assert.equal(c.events.length, 1, 'a late directory notification cannot duplicate the command');
    } finally {
      c.close();
    }
    const busy = host(count => {
      if (count === 1) {
        set('hero.gap', '9');
        set('hero.gap', '14');
      }
    });
    try {
      set('hero.gap', '5');
      busy.report('hero');
      busy.report('hero');
      assert.deepEqual(busy.events.map(row => row[1]), [5, 9, 14],
        'commands arriving during delivery still precede the final disk observation');
    } finally {
      busy.close();
    }
    console.log('Each live host receives rapid commands exactly once, including a return to the original value');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Keep the filesystem real but deliver individual file events explicitly. Prove
// that a delayed directory event or an old inode cannot duplicate an edit.
if (process.platform === 'darwin') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-replacements-'));
  const files = createSubjectFiles(dir);
  const file = path.join(files.dir, 'hero.json');
  const active = new Set();
  const original = fs.watch;
  const seen = [];
  try {
    fs.watch = (target, opts, notify) => {
      if (target !== file) return original(target, opts, notify);
      fs.statSync(target); // Like watch(), refuse a path that has disappeared.
      const watcher = new EventEmitter();
      watcher.close = () => active.delete(watcher);
      watcher.notify = notify;
      active.add(watcher);
      return watcher;
    };
    const watcher = watchReplacements(files, change => {
      if (change) seen.push(change.text === null ? null : JSON.parse(change.text).values.size);
    });
    const replace = size => {
      fs.writeFileSync(file + '.tmp', JSON.stringify({ values: { size } }));
      fs.renameSync(file + '.tmp', file);
    };
    fs.mkdirSync(files.dir, { recursive: true });
    replace(10);
    files.baseline();
    const first = watcher.connect();
    const second = watcher.connect();
    assert.equal(active.size, 1);
    first();
    const [old] = active;
    replace(11);
    old.notify();
    const [next] = active;
    assert.notEqual(old, next);
    replace(12);
    old.notify();
    assert.deepEqual(seen, [11]);
    next.notify();
    watcher.report(file);
    assert.deepEqual(seen, [11, 12]);
    fs.unlinkSync(file);
    [...active][0].notify();
    assert.equal(active.size, 0);
    replace(13);
    watcher.report(file);
    assert.equal(active.size, 1);
    [...active][0].emit('error', new Error('watch error'));
    assert.equal(active.size, 0);
    replace(14);
    watcher.report(file);
    assert.equal(active.size, 1);
    assert.deepEqual(seen, [11, 12, null, 13, 14]);
    second();
    assert.equal(active.size, 0, 'last disconnect closes the file watchers');
    watcher.report(file);
    assert.equal(active.size, 0, 'a delayed directory event cannot reopen them');
    console.log('Subject watches follow replacements and recover from deletion and watch errors until the last page leaves');
  } finally {
    fs.watch = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function page(subjects) {
  const sent = [];
  const handlers = new Map();
  const timers = [];
  const ready = [];
  const channel = { send: (event, data) => sent.push({ event, data }), on: (event, listener) => handlers.set(event, listener), ready: (listener) => ready.push(listener) };
  const context = vm.createContext({ channel, window: { addEventListener() {} }, setTimeout: (fn) => timers.push(fn), clearTimeout() {}, console });
  vm.runInContext(subjectBridgeCode(Object.fromEntries(Object.entries(subjects).map(([k, v]) => [k, JSON.stringify(v)]))), context);
  const inner = vm.runInContext('globalThis', context)[Symbol.for('dialstudio.subjectFiles')];
  // Objects from the sandbox are of another realm: compare them as plain JSON.
  const bridge = { read: (subject) => JSON.parse(JSON.stringify(inner.read(subject))), write: (subject, file) => inner.write(subject, file), subscribe: (l) => inner.subscribe(l) };
  const heard = [];
  bridge.subscribe((subject, file) => heard.push([subject, JSON.parse(JSON.stringify(file))]));
  return {
    bridge, heard,
    changed(change) { handlers.get('dialstudio:subject-changed')({ work: 'default', ...change }); },
    connect() { for (const listener of ready) listener(); },
    sent: (event) => sent.filter((m) => m.event === event).map((m) => m.data),
    flush() { for (const run of timers.splice(0)) run(); },
    // `files` by Subject; null for a file that is there but half-saved.
    answer(id, files) {
      handlers.get('dialstudio:subject-snapshot')({ work: 'default', to: id, files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, { text: v === null ? null : JSON.stringify(v), writtenAt: 1 }])) });
    },
  };
}

// Connecting asks for the files, naming this page; again on every reconnect.
{
  const p = page({ hero: { values: { size: 40 } } });
  assert.deepEqual(p.sent('dialstudio:subject-sync'), []);
  p.connect();
  const [ask] = p.sent('dialstudio:subject-sync');
  assert.equal(ask.work, 'default');
  assert.equal(typeof ask.from, 'string');
  p.connect();
  assert.equal(p.sent('dialstudio:subject-sync').length, 2, 'asked again after a reconnect');

  // An answer for another page is not this page's.
  p.answer('someone-else', { hero: { values: { size: 1 } } });
  assert.deepEqual(p.heard, []);
  // The disk wins where the page has nothing of its own; a Subject gone from disk goes; a new one comes.
  p.answer(ask.from, { other: { values: { x: 1 } }, hero: { values: { size: 33 } } });
  assert.deepEqual(p.bridge.read('hero'), { values: { size: 33 } });
  assert.deepEqual(p.bridge.read('other'), { values: { x: 1 } });
  p.answer(ask.from, { hero: { values: { size: 33 } } });
  assert.equal(p.bridge.read('other'), null, 'a file gone from disk goes from the page');
  assert.deepEqual(p.heard.map(([subject]) => subject), ['hero', 'other', 'other'], 'an unchanged file is not heard again');
  p.flush();
  assert.deepEqual(p.sent('dialstudio:subject-write'), [], 'taking the disk\'s files writes nothing back');
}

// Reconnecting after a lost write to an existing file reports the previous
// confirmed text. The next drag must use that base, not the lost edit.
{
  const before = { values: { size: 8 } };
  const p = page({ hero: before });
  p.bridge.write('hero', { values: { size: 4 } });
  p.flush();
  const first = p.sent('dialstudio:subject-write')[0];
  p.connect();
  p.answer(first.from, { hero: before });
  p.flush();
  const retry = p.sent('dialstudio:subject-write')[1];
  assert.equal(retry?.base, first.base, 'reconnect retries an unconfirmed change against the actual file');
  assert.equal(retry.text, first.text);
  p.changed({ ...retry });
  p.bridge.write('hero', { values: { size: 10 } });
  p.flush();
  assert.equal(p.sent('dialstudio:subject-write').at(-1).base, retry.text);
}

// A page has sent a drag while its server was busy. The CLI changed
// the same value to match the drag and then returned to the original base.
{
  const v = size => ({ values: { size } });
  const p = page({ hero: v(8) });
  const cli = size => p.changed({ subject: 'hero', from: null, text: JSON.stringify(v(size)) });
  p.bridge.write('hero', v(4));
  p.flush();
  const sent = p.sent('dialstudio:subject-write')[0];
  cli(4);
  cli(8);
  p.changed(sent);
  assert.deepEqual(p.bridge.read('hero'), v(4), 'the page agrees with the drag the server just published');
  cli(15);
  assert.deepEqual(p.bridge.read('hero'), v(15), 'no phantom local change can overwrite the next command');
  p.flush();
  assert.equal(p.sent('dialstudio:subject-write').length, 1);
}

for (const flushLater of [true, false]) {
  const v = size => ({ values: { size } });
  const p = page({ hero: v(8) });
  p.bridge.write('hero', v(4));
  p.flush();
  const first = p.sent('dialstudio:subject-write')[0];
  p.bridge.write('hero', v(8));
  if (flushLater) p.flush();
  p.changed(first);
  assert.deepEqual(p.bridge.read('hero'), v(8), 'an old acknowledgement cannot undo a newer drag back to the original');
  p.flush();
  const last = p.sent('dialstudio:subject-write').at(-1);
  assert.equal(last.base, first.text);
  p.changed(last);
  p.changed({ subject: 'hero', from: null, text: JSON.stringify(v(15)) });
  assert.deepEqual(p.bridge.read('hero'), v(15));
}

// The page's own change, not on disk yet, stays over the answer; the disk's other changes are taken; the merged file
// goes back to disk on top of what the disk holds.
{
  const p = page({ hero: { values: { size: 40, gap: 8 } } });
  p.connect();
  const id = p.sent('dialstudio:subject-sync')[0].from;
  p.bridge.write('hero', { values: { size: 41, gap: 8 } });
  p.answer(id, { hero: { values: { size: 7, gap: 20 } } });
  assert.deepEqual(p.bridge.read('hero'), { values: { size: 41, gap: 20 } });
  p.flush();
  const [write] = p.sent('dialstudio:subject-write');
  assert.deepEqual(JSON.parse(write.text), { values: { size: 41, gap: 20 } });
  assert.deepEqual(JSON.parse(write.base), { values: { size: 7, gap: 20 } });
}

// A file that is there but half-saved when the page connects is not taken as gone: the page keeps its own changes.
{
  const p = page({ hero: { values: { size: 40 } } });
  p.connect();
  const id = p.sent('dialstudio:subject-sync')[0].from;
  p.bridge.write('hero', { values: { size: 41 } });
  p.answer(id, { hero: null });
  assert.deepEqual(p.bridge.read('hero'), { values: { size: 41 } });
  assert.deepEqual(p.heard, []);
  p.flush();
  assert.deepEqual(JSON.parse(p.sent('dialstudio:subject-write')[0].text), { values: { size: 41 } }, 'its change still goes to disk');
}

// Issue #122: round ten's --expanded and the live --collapsed can both finish before the watcher runs.
// A page saw the intermediate state, so it needs the last change even though the file is back where it started.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-live-organize-'));
  try {
    fs.cpSync(path.join(root, 'scripts/fixtures/structure'), dir, { recursive: true });
    const files = createSubjectFiles(dir);
    const card = path.join(files.dir, 'card.json');
    const hero = path.join(files.dir, 'hero.json');
    files.baseline();
    const section = (flag) => execFileSync(process.execPath, [path.join(root, 'dist/writer/cli.js'), 'section', 'card', '外观', flag], { cwd: dir });
    section('--collapsed');
    const collapsed = files.changed(card).text;
    assert.equal(JSON.parse(collapsed).structure.sections[0].collapsed, true);
    for (const source of ['snapshot', 'read']) {
      section('--expanded');
      const seen = source === 'snapshot' ? (await files.snapshot()).card.text : files.read().card;
      assert.equal(JSON.parse(seen).structure.sections[0].collapsed, undefined, `${source} saw the Section open`);
      section('--collapsed');
      assert.equal(files.changed(card)?.text, collapsed, `the watcher reports the collapse after ${source} saw the Section open`);
      assert.equal(files.changed(card), null, 'a second event for the same file is still ignored');
      assert.equal(files.changed(hero), null, 'an unchanged Subject is still ignored');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// The server answers only after the writes queued before the question have landed, and the answer does not hide
// the change from the watcher (other pages still hear about it).
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-sync-'));
  try {
    const files = createSubjectFiles(dir);
    const write = files.write('hero', JSON.stringify({ values: { size: 41 } }), null);
    const answers = [];
    answerSubjectSync(files, { work: 'default', from: 'p1' }, (answer) => answers.push(answer), assert.fail);
    answerSubjectSync(files, { work: 'default' }, () => assert.fail('a question without a page id is not answered'), assert.fail);
    await write;
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(answers.length, 1);
    assert.equal(answers[0].to, 'p1');
    assert.equal(answers[0].files.hero.text, '{"values":{"size":41}}', 'the answer holds the write queued before it');
    assert.equal(typeof answers[0].files.hero.writtenAt, 'number');
    const file = path.join(files.dir, 'hero.json');
    fs.writeFileSync(file, '{"values": {"si');
    assert.deepEqual((await files.snapshot()).hero.text, null, 'a half-saved file is answered as there but unreadable');
    fs.writeFileSync(file, JSON.stringify({ values: { size: 7 } }));
    await files.snapshot();
    assert.deepEqual(files.changed(file)?.text, '{"values":{"size":7}}', 'the watcher still reports a change the answer already read');
    // So does a page load (the Vite client module, the proxy's HTML prelude) between the edit and the watcher's event.
    fs.writeFileSync(file, JSON.stringify({ values: { size: 8 } }));
    assert.deepEqual(files.read(), { hero: '{"values":{"size":8}}' });
    assert.deepEqual(files.changed(file)?.text, '{"values":{"size":8}}', 'the watcher still reports a change a page load already read');
    const edited = JSON.stringify({ values: { size: 9 } });
    fs.writeFileSync(file, edited);
    assert.equal(await files.write('hero', edited), null, 'an identical write makes no broadcast');
    assert.equal(files.changed(file)?.text, edited, 'the watcher still reports the edit after a no-op write');
    const other = JSON.stringify({ values: { size: 10 } });
    fs.writeFileSync(file, other);
    assert.equal(await files.write('hero', other), null);
    fs.writeFileSync(file, edited);
    assert.equal(files.changed(file)?.text, edited, 'a no-op write cannot hide a return to the last broadcast');
    assert.equal(await files.write('hero', edited), null);
    assert.equal(files.changed(file), null, 'a write matching the broadcast needs no new event');

    // If a page sent the new value too, it needs an acknowledgement before it can see a return to its old base.
    const p = page({ hero: JSON.parse(edited) });
    p.bridge.write('hero', JSON.parse(other));
    p.flush();
    const [sent] = p.sent('dialstudio:subject-write');
    fs.writeFileSync(file, other);
    keepSubjectWrite(files, sent, p.changed, assert.fail);
    await files.snapshot(); // Queued after the write and its acknowledgement.
    fs.writeFileSync(file, edited);
    p.changed(files.changed(file));
    assert.deepEqual(p.bridge.read('hero'), JSON.parse(edited), 'the sender follows a revert after its write matched the file');

    // A page can also see the file disappear and need to hear when the same file comes back.
    fs.rmSync(files.dir, { recursive: true });
    assert.deepEqual(await files.snapshot(), {});
    fs.mkdirSync(files.dir);
    fs.writeFileSync(file, edited);
    assert.equal(files.changed(file)?.text, edited, 'the recreated file reaches the page that saw it gone');

    // A reconnect during a partial save keeps the page's old file, even if it missed the preceding deletion.
    fs.unlinkSync(file);
    assert.equal(files.changed(file)?.text, null);
    fs.writeFileSync(file, '{"values":');
    assert.equal((await files.snapshot()).hero.text, null);
    assert.equal(files.changed(file), null, 'the watcher still ignores an incomplete file');
    fs.unlinkSync(file);
    assert.equal(files.changed(file)?.text, null, 'a page that kept its old file hears about the final deletion');
    assert.equal(files.changed(file), null, 'the deletion is reported once');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// On first registration a page can still be writing its declaration when the
// CLI publishes a new value. The change must reach the page for merging.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-staging-'));
  const files = createSubjectFiles(dir);
  const target = path.join(files.dir, 'hero.json');
  const write = fs.promises.writeFile;
  try {
    fs.mkdirSync(files.dir, { recursive: true });
    const before = { values: { size: 40 }, defaults: { size: 40 } };
    const registered = { ...before, declared: { label: 'Hero', controls: { size: { type: 'slider', min: 0, max: 100 } } } };
    fs.writeFileSync(target, JSON.stringify(before));
    const p = page({ hero: before });
    p.bridge.write('hero', registered);
    p.flush();
    fs.promises.writeFile = async (...args) => {
      await write(...args);
      execFileSync(process.execPath, [path.join(root, 'dist/writer/cli.js'), 'set', 'hero.size', '72'], { cwd: dir });
    };
    keepSubjectWrite(files, p.sent('dialstudio:subject-write')[0], p.changed, assert.fail);
    await files.snapshot();
    fs.promises.writeFile = write;
    assert.equal(JSON.parse(fs.readFileSync(target, 'utf8')).values.size, 72, 'a page registration cannot overwrite a completed CLI change');
    const merged = { ...registered, values: { size: 72 } };
    assert.deepEqual(p.bridge.read('hero'), merged, 'the bridge has both the declaration and the CLI change');
    p.flush();
    const retry = p.sent('dialstudio:subject-write').at(-1);
    keepSubjectWrite(files, retry, p.changed, assert.fail);
    await files.snapshot();
    assert.deepEqual(JSON.parse(fs.readFileSync(target, 'utf8')), merged);
    assert.deepEqual(fs.readdirSync(files.dir), ['hero.json']);
  } finally {
    fs.promises.writeFile = write;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Let a page finish staging a drag after the CLI has checked its originals,
// just before it replaces the first of two files. The same page bridge that
// handles normal edit conflicts must merge the user's value onto the CLI edit.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-publish-'));
  const files = createSubjectFiles(dir);
  const target = path.join(files.dir, 'hero.json');
  const write = fs.promises.writeFile;
  const gate = path.join(dir, 'continue');
  try {
    fs.cpSync(path.join(root, 'scripts/fixtures/cli-project'), dir, { recursive: true });
    const initial = JSON.parse(files.read().hero);
    const p = page({ hero: initial });
    const paused = path.join(dir, 'pause.cjs');
    fs.writeFileSync(paused, `
      const fs = require('node:fs');
      const rename = fs.renameSync;
      fs.renameSync = function (from, to) {
        if (to.endsWith('hero.json')) {
          fs.writeFileSync('ready', '');
          const deadline = Date.now() + 10000;
          while (!fs.existsSync('continue')) {
            if (Date.now() > deadline) throw new Error('page did not stage its edit');
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2);
          }
        }
        return rename(from, to);
      };
    `);
    const child = promisify(execFile)(process.execPath, ['--require', paused, path.join(root, 'dist/writer/cli.js'),
      'set', 'hero.size', '72', 'backdrop.blur', '6'], { cwd: dir });
    const deadline = Date.now() + 10000;
    while (!fs.existsSync(path.join(dir, 'ready'))) {
      if (Date.now() > deadline) throw new Error('CLI did not reach publication');
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    fs.promises.writeFile = async (...args) => {
      await write(...args);
      // Yield one turn for the server to try to publish, with the CLI still paused.
      setImmediate(() => fs.writeFileSync(gate, ''));
    };
    p.bridge.write('hero', { ...initial, values: { ...initial.values, gap: 18 } });
    p.flush();
    keepSubjectWrite(files, p.sent('dialstudio:subject-write')[0], p.changed, assert.fail);
    await Promise.all([child, files.snapshot()]);
    fs.promises.writeFile = write;
    p.flush();
    for (const retry of p.sent('dialstudio:subject-write').slice(1)) keepSubjectWrite(files, retry, p.changed, assert.fail);
    await files.snapshot();
    const final = JSON.parse(fs.readFileSync(target, 'utf8'));
    assert.equal(final.values.gap, 18, 'the page drag survives the CLI rename');
    assert.equal(final.values.size, 72, 'the CLI edit survives the page drag');
    assert.equal(JSON.parse(files.read().backdrop).values.blur, 6);
    assert.deepEqual(p.bridge.read('hero'), final);
    assert.deepEqual(fs.readdirSync(files.dir).sort(), ['backdrop.json', 'hero.json', 'legacy.json']);
    console.log('A page and a multi-Subject CLI command keep both edits at the last rename');
  } finally {
    fs.promises.writeFile = write;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Pause after publishing the first Subject. A failed second rename restores
// it and must not create two spurious history entries in a connected page.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-rollback-'));
  const files = createSubjectFiles(dir);
  const events = [];
  const changes = watchReplacements(files, change => { if (change) events.push(change); });
  const gate = path.join(dir, 'continue');
  let close;
  try {
    fs.cpSync(path.join(root, 'scripts/fixtures/undo'), dir, { recursive: true });
    files.baseline();
    close = changes.connect();
    const fail = path.join(dir, 'fail.cjs');
    fs.writeFileSync(fail, `
      const fs = require('node:fs');
      const rename = fs.renameSync;
      fs.renameSync = function (from, to) {
        if (!to.endsWith('box.json')) return rename(from, to);
        fs.writeFileSync('ready', '');
        const deadline = Date.now() + 5000;
        while (!fs.existsSync('continue') && Date.now() < deadline) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2);
        throw new Error('second rename failed');
      };
    `);
    const command = promisify(execFile)(process.execPath, ['--require', fail,
      path.join(root, 'dist/writer/cli.js'), 'set', 'hero.gap', '4', 'box.padLeft', '20'], { cwd: dir });
    const deadline = Date.now() + 4000;
    while (!fs.existsSync(path.join(dir, 'ready')) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
    const hero = path.join(files.dir, 'hero.json');
    assert.equal(JSON.parse(fs.readFileSync(hero)).values.gap, 4, 'the first rename has happened');
    changes.report(hero);
    const snapshot = files.snapshot();
    const pending = files.write('hero', '{"values":{"gap":20}}', '{"values":{"gap":3}}');
    await new Promise(resolve => setTimeout(resolve, 15));
    fs.writeFileSync(gate, '');
    await assert.rejects(command, /second rename failed/);
    assert.equal(JSON.parse(fs.readFileSync(hero)).values.gap, 8);
    assert.equal(JSON.parse((await snapshot).hero.text).values.gap, 8, 'reconnect sees the committed file');
    assert.equal(JSON.parse((await pending).text).values.gap, 8, 'a stale write receives the committed base');
    changes.report(hero);
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.deepEqual(events, [], 'a failed rename never reaches a live page');
  } finally {
    close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// A first write can fail before the page has a confirmed base. Its next edit
// must still create a file. A reconnect must recover a lost first request too.
for (const failure of ['staging', 'after deletion', 'disconnect']) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-initial-write-'));
  const files = createSubjectFiles(dir);
  const target = path.join(files.dir, 'hero.json');
  const write = fs.promises.writeFile;
  try {
    const p = page({});
    const send = size => {
      p.bridge.write('hero', { values: { size } });
      p.flush();
      return p.sent('dialstudio:subject-write').at(-1);
    };
    const first = send(40);
    assert.equal(first.base, null);
    if (failure !== 'disconnect') {
      if (failure === 'after deletion') assert.equal(files.changed(target).text, null);
      const errors = [];
      fs.promises.writeFile = async () => { throw new Error('temporary write failure'); };
      keepSubjectWrite(files, first, p.changed, message => errors.push(message));
      await files.snapshot();
      fs.promises.writeFile = write;
      assert.match(errors[0], /temporary write failure/);
    } else {
      p.connect();
      p.answer(first.from, {});
    }
    assert.ok(!fs.existsSync(target));
    if (failure === 'after deletion') {
      p.flush();
      const retry = p.sent('dialstudio:subject-write').at(-1);
      assert.equal(retry.base, null);
      assert.equal(p.sent('dialstudio:subject-write').length, 2, 'the failed creation is retried');
      fs.promises.writeFile = async () => { throw new Error('disk still unavailable'); };
      keepSubjectWrite(files, retry, p.changed, () => {});
      await files.snapshot();
      fs.promises.writeFile = write;
      p.flush();
      assert.equal(p.sent('dialstudio:subject-write').length, 2, 'persistent failure does not loop');
    }
    const drag = send(52);
    assert.equal(drag.base, null, 'a failed initial write never established a base');
    keepSubjectWrite(files, drag, p.changed, assert.fail);
    const state = await files.snapshot();
    assert.deepEqual(JSON.parse(state.hero.text).values, { size: 52 });
    assert.deepEqual(page({ hero: JSON.parse(state.hero.text) }).bridge.read('hero').values, { size: 52 });
    p.flush();
    assert.equal(p.sent('dialstudio:subject-write').length, failure === 'after deletion' ? 3 : 2, 'no retry after success');
  } finally {
    fs.promises.writeFile = write;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// The watcher is already suppressed while a stale request waits in the queue.
// Only a page with no previous base can create a missing Subject.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-queued-'));
  const files = createSubjectFiles(dir);
  const target = path.join(files.dir, 'hero.json');
  try {
    const before = { values: { size: 40 } };
    await files.write('hero', JSON.stringify(before), null);
    const p = page({ hero: before });
    p.bridge.write('hero', { values: { size: 41 } });
    p.flush();
    keepSubjectWrite(files, p.sent('dialstudio:subject-write')[0], p.changed, assert.fail);
    fs.unlinkSync(target);
    assert.equal(files.changed(target), null, 'the page write has been queued');
    await files.snapshot();
    assert.ok(!fs.existsSync(target), 'a queued write cannot resurrect a deleted file');
    assert.deepEqual(p.heard, [['hero', null]]);
    assert.equal(p.bridge.read('hero'), null);
    fs.writeFileSync(target, '{"values":');
    await assert.rejects(files.write('hero', JSON.stringify(before), null), /unreadable/);
    assert.equal(fs.readFileSync(target, 'utf8'), '{"values":', 'a partial save is not an invitation to create the file');
    fs.unlinkSync(target);
    const write = fs.promises.writeFile;
    try {
      fs.promises.writeFile = async (...args) => {
        await write(...args);
        fs.writeFileSync(target, '{"values":');
      };
      await assert.rejects(files.write('hero', JSON.stringify(before), null), /unreadable/);
      assert.equal(fs.readFileSync(target, 'utf8'), '{"values":', 'preserve an incomplete file that appeared during staging');
    } finally {
      fs.promises.writeFile = write;
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// The only deletion event can arrive during a page write, when this file's
// watcher is suppressed. Tell all pages even if staging itself fails.
for (const failure of [false, true]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-delete-'));
  const files = createSubjectFiles(dir);
  const target = path.join(files.dir, 'hero.json');
  const write = fs.promises.writeFile;
  try {
    fs.mkdirSync(files.dir, { recursive: true });
    const before = { values: { size: 40 } };
    fs.writeFileSync(target, JSON.stringify(before));
    files.baseline();
    const p = page({ hero: before });
    p.bridge.write('hero', { values: { size: 41 } });
    p.flush();
    fs.promises.writeFile = async (...args) => {
      await write(...args);
      fs.unlinkSync(target);
      assert.equal(files.changed(target), null, 'the writer is still active');
      if (failure) throw new Error('interrupted staging');
    };
    const errors = [];
    keepSubjectWrite(files, p.sent('dialstudio:subject-write')[0], p.changed, message => errors.push(message));
    await files.snapshot();
    assert.equal(p.bridge.read('hero'), null, 'a deletion during staging reaches the page');
    assert.deepEqual(p.heard, [['hero', null]]);
    assert.equal(files.changed(target), null, 'a late duplicate deletion stays silent');
    assert.deepEqual(fs.readdirSync(files.dir), []);
    if (failure) assert.match(errors[0], /interrupted staging/);
    else assert.deepEqual(errors, []);
  } finally {
    fs.promises.writeFile = write;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// A page may send the exact value the CLI just set. Another page must still undo the entire command in one step,
// even when one Subject reaches it through the acknowledgement and the other through the watcher.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-sync-undo-'));
  try {
    fs.cpSync(path.join(root, 'scripts/fixtures/cli-organize'), dir, { recursive: true });
    const files = createSubjectFiles(dir);
    const initial = files.read();
    const viewer = page({ hero: JSON.parse(initial.hero), card: JSON.parse(initial.card) });
    globalThis[Symbol.for('dialstudio.subjectFiles')] = viewer.bridge;
    const { DialStore } = await import('../dist/store/index.js');
    DialStore.registerPanel('hero', 'Hero', { size: [40, 0, 100], gap: [8, 0, 32], tint: '#ff0000', visible: true }, undefined, { retainOnUnmount: true });
    DialStore.registerPanel('card', 'Card', { radius: [12, 0, 48] }, undefined, { retainOnUnmount: true });
    const shown = () => [DialStore.getValues('hero').size, DialStore.getValues('card').radius];
    assert.deepEqual(shown(), [60, 20]);
    execFileSync(process.execPath, [path.join(root, 'dist/writer/cli.js'), 'set', 'hero.size', '70', 'card.radius', '30'], { cwd: dir });
    const card = path.join(files.dir, 'card.json');
    const hero = path.join(files.dir, 'hero.json');
    assert.equal(fs.statSync(hero).mtimeMs, fs.statSync(card).mtimeMs, 'one set stamps both files together');
    const text = JSON.stringify(JSON.parse(fs.readFileSync(card, 'utf8')));
    keepSubjectWrite(files, { subject: 'card', from: 'other-page', text, base: initial.card }, viewer.changed, assert.fail);
    await files.snapshot();
    viewer.changed(files.changed(hero));
    assert.deepEqual(shown(), [70, 30]);
    assert.equal(DialStore.undo(), true);
    assert.deepEqual(shown(), [60, 20], 'one undo reverts both Subjects from the same CLI command');
    assert.equal(DialStore.redo(), true);
    assert.deepEqual(shown(), [70, 30]);

    // Simulate adjacent commands one millisecond apart without depending on how long Node took to start.
    const set = (subject, value, ms) => {
      execFileSync(process.execPath, [path.join(root, 'dist/writer/cli.js'), 'set', subject, value], { cwd: dir });
      const file = subject.startsWith('hero.') ? hero : card;
      const time = new Date(ms);
      fs.utimesSync(file, time, time);
      viewer.changed(files.changed(file));
    };
    set('hero.size', '71', 1700000000000);
    set('card.radius', '31', 1700000000001);
    assert.deepEqual(shown(), [71, 31]);
    assert.equal(DialStore.undo(), true);
    assert.deepEqual(shown(), [71, 30], 'one undo takes back only the later set');
    assert.equal(DialStore.undo(), true);
    assert.deepEqual(shown(), [70, 30]);
    assert.equal(DialStore.redo(), true);
    assert.deepEqual(shown(), [71, 30], 'the earlier command redoes on its own');
    assert.equal(DialStore.redo(), true);
    assert.deepEqual(shown(), [71, 31]);

    // External tools still write files in quick succession, without a shared timestamp.
    const checkout = (subject, key, value, writtenAt) => {
      const file = JSON.parse(fs.readFileSync(path.join(files.dir, subject + '.json'), 'utf8'));
      file.values[key] = value;
      viewer.changed({ subject, text: JSON.stringify(file), writtenAt });
    };
    checkout('hero', 'size', 74, 1700000000100.25);
    checkout('card', 'radius', 34, 1700000000120.75);
    assert.deepEqual(shown(), [74, 34]);
    assert.equal(DialStore.undo(), true);
    assert.deepEqual(shown(), [71, 31], 'one checkout still undoes in one step');
  } finally {
    delete globalThis[Symbol.for('dialstudio.subjectFiles')];
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log('Subject sync: the page asks on connect, takes the disk\'s files, keeps its own changes; the server answers after queued writes and reports a change back to the original file');
