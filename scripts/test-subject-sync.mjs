// Run after npm run build. Issue #54, without a browser: the page asks for every Subject file each time its change
// channel connects, and the answer is taken like a change made elsewhere. The page's bridge (subjectBridgeCode in
// src/vite/client.ts, all hosts) runs in a sandbox with a fake channel; the server half (createSubjectFiles in
// src/vite/subject-files.ts) runs on a scratch folder.
import assert from 'node:assert/strict';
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
const { createSubjectFiles, answerSubjectSync } = await load('src/vite/subject-files.ts', 'node');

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
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log('Subject sync: the page asks on connect, takes the disk\'s files, keeps its own changes; the server answers after queued writes');
