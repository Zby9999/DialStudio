// Run after npm run build. Retired values (issue #74): when a tuned control leaves the code, its value moves to the
// Subject file's `retired` block with the default and declaration it had, applies to nothing and shows nowhere; when a
// control of the same key and a compatible type is declared again, the value comes back as the current value,
// reconciled by the rules of Ticket #6, and leaves `retired`. Drives the page's store through its public interface,
// with an in-memory Subject-file bridge in place of the dev server's, on both ways new code arrives: a page opened
// after the edit (registration reads the file) and a hot update (the page is open).
import assert from 'node:assert/strict';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

const files = new Map();
const listeners = new Set();
globalThis[Symbol.for('dialstudio.subjectFiles')] = {
  read: (subject) => (files.has(subject) ? structuredClone(files.get(subject)) : null),
  write: (subject, file) => files.set(subject, structuredClone(file)),
  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
/** The file changed on disk, written by someone else (an agent's command), as the dev server reports it. */
function changedElsewhere(subject, file) {
  files.set(subject, structuredClone(file));
  for (const listener of listeners) listener(subject, structuredClone(file), Date.now());
}
const { DialStore } = await import(path.join(root, 'dist/store/index.js'));
const quiet = console.warn;
console.warn = () => {};

let next = 0;
const options = { retainOnUnmount: true };
/** A Subject opened with `config`, tuned to `tune`: its file is what a later page load reads. */
function tuned(config, tune) {
  const id = `r${next++}`;
  DialStore.registerPanel(id, id, config, undefined, options);
  DialStore.updateValues(id, tune);
  return id;
}
/** The page is reloaded with new code: the Subject registers again from its file. */
function reload(id, config) {
  DialStore.unregisterPanel(id);
  // Nothing of the old page stays in memory: the next registration reads the file.
  changedElsewhere(id, files.get(id));
  DialStore.registerPanel(id, id, config, undefined, options);
}

const spring = { type: 'spring', visualDuration: 0.3, bounce: 0.2 };
const tunedSpring = { type: 'spring', visualDuration: 0.8, bounce: 0.4 };
const pair = { type: 'pair', of: { padLeft: 16, padRight: 16 }, range: [0, 64, 1], lock: 'unlocked' };
const everything = {
  size: [40, 0, 100, 1],
  on: false,
  mode: { type: 'select', options: ['a', 'b', 'c'], default: 'a' },
  ink: { type: 'color', default: '#000000', tokens: ['--brand', '--ink'] },
  title: { type: 'text', default: 'Hi' },
  motion: spring,
  padding: pair,
  keep: [1, 0, 10, 1],
};
const allTuned = { size: 70, on: true, mode: 'c', ink: 'var(--brand)', title: 'Mine', motion: tunedSpring, padding: true, padLeft: 30, padRight: 30 };

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('a tuned control removed from the code leaves the page and the values, and is kept in retired with its default and declaration', () => {
    const id = tuned({ size: [40, 0, 100, 1], keep: [1, 0, 10, 1] }, { size: 70 });
    reload(id, { keep: [1, 0, 10, 1] });
    assert.deepEqual(DialStore.getValues(id), { keep: 1 }, 'the page no longer has it');
    assert.deepEqual(files.get(id).values, { keep: 1 });
    assert.deepEqual(files.get(id).retired, { size: { value: 70, default: 40, control: { type: 'slider', min: 0, max: 100, step: 1 } } });
  });

  test('put back with the same key and type, the value comes back, clamped to a narrowed range, and leaves retired', () => {
    const id = tuned({ size: [40, 0, 100, 1], gap: [8, 0, 20, 1], keep: [1, 0, 10, 1] }, { size: 70, gap: 15 });
    reload(id, { keep: [1, 0, 10, 1] });
    reload(id, { size: [40, 0, 60, 5], gap: [8, 0, 20, 1], keep: [1, 0, 10, 1] });
    assert.deepEqual(DialStore.getValues(id), { size: 60, gap: 15, keep: 1 }, 'back as the current values, size clamped to 60');
    assert.deepEqual(files.get(id).values, { size: 60, gap: 15, keep: 1 });
    assert.equal(files.get(id).retired, undefined, 'nothing left in retired');
  });

  test('an untouched control removed from the code is not retired', () => {
    const id = tuned({ size: [40, 0, 100, 1], gap: [8, 0, 20, 1] }, { gap: 12 });
    reload(id, {});
    assert.deepEqual(Object.keys(files.get(id).retired), ['gap']);
    reload(id, { size: [50, 0, 100, 1], gap: [8, 0, 20, 1] });
    assert.deepEqual(DialStore.getValues(id), { size: 50, gap: 12 }, 'size starts from its new default');
  });

  test('put back as another type, the value does not come back and stays in retired', () => {
    const id = tuned({ size: [40, 0, 100, 1] }, { size: 70 });
    reload(id, {});
    reload(id, { size: { type: 'text', default: 'big' } });
    assert.deepEqual(DialStore.getValues(id), { size: 'big' });
    assert.deepEqual(files.get(id).retired.size.value, 70, 'still retired');
    reload(id, {});
    reload(id, { size: [40, 0, 100, 1] });
    assert.equal(DialStore.getValues(id).size, 70, 'a slider again: the slider value comes back');
    // One entry per key: a tuned value of the other type, retired later, takes its place.
    reload(id, { size: { type: 'text', default: 'big' } });
    DialStore.updateValues(id, { size: 'huge' });
    reload(id, {});
    assert.deepEqual(files.get(id).retired.size, { value: 'huge', default: 'big', control: { type: 'text' } });
  });

  test('every control type is retired and comes back: pair values and lock, color token reference, Transition', () => {
    const id = tuned(everything, allTuned);
    reload(id, { keep: [1, 0, 10, 1] });
    const retired = files.get(id).retired;
    assert.deepEqual(Object.keys(retired).sort(), ['ink', 'mode', 'motion', 'on', 'padLeft', 'padRight', 'padding', 'size', 'title']);
    assert.deepEqual(retired.padLeft, { value: 30, default: 16, control: { type: 'slider', min: 0, max: 64, step: 1 }, pair: 'padding' });
    assert.deepEqual(retired.padding, { value: true, default: false, control: { type: 'pair', keys: ['padLeft', 'padRight'], ranges: [[0, 64, 1], [0, 64, 1]], lock: 'unlocked' } });
    assert.equal(retired.ink.value, 'var(--brand)', 'the token reference, not its color');
    assert.equal(retired.ink.control.type, 'color');
    assert.deepEqual(retired.motion.value, tunedSpring);
    assert.deepEqual(DialStore.getValues(id), { keep: 1 });
    reload(id, everything);
    assert.deepEqual(DialStore.getValues(id), { ...allTuned, keep: 1 });
    assert.equal(files.get(id).retired, undefined);
  });

  test('restored values are reconciled: a dropped option, a token no longer offered, a pair now locked', () => {
    const id = tuned(everything, { mode: 'c', ink: 'var(--ink)', padLeft: 10, padRight: 20 });
    reload(id, { keep: [1, 0, 10, 1] });
    reload(id, {
      ...everything,
      mode: { type: 'select', options: ['a', 'b'], default: 'a' },
      ink: { type: 'color', default: '#000000', tokens: ['--brand'] },
      padding: { ...pair, lock: 'locked' },
    });
    const values = DialStore.getValues(id);
    assert.equal(values.mode, 'a', 'the option is gone: the default');
    assert.equal(values.ink, '#000000', 'the token is no longer offered: the default');
    assert.deepEqual([values.padding, values.padLeft, values.padRight], [true, 10, 10], 'a pair locked in code stays equal');
  });

  test('on a hot update too: retired, written to the file, back when the code is undone; neither is an undo step', () => {
    const id = tuned({ size: [40, 0, 100, 1], keep: [1, 0, 10, 1] }, { size: 70 });
    while (DialStore.undo()) {}
    DialStore.updateValues(id, { size: 77 });
    DialStore.updatePanel(id, id, { keep: [1, 0, 10, 1] }, undefined, options);
    assert.deepEqual(DialStore.getValues(id), { keep: 1 });
    assert.deepEqual(files.get(id).retired.size, { value: 77, default: 40, control: { type: 'slider', min: 0, max: 100, step: 1 } });
    DialStore.updatePanel(id, id, { size: [40, 0, 100, 1], keep: [1, 0, 10, 1] }, undefined, options);
    assert.equal(DialStore.getValues(id).size, 77);
    assert.equal(files.get(id).retired, undefined);
    assert.equal(DialStore.undo(), true, 'the user\'s change is a step');
    assert.equal(DialStore.getValues(id).size, 40);
    assert.equal(DialStore.undo(), false, 'retiring and restoring added none');
  });

  test('an agent\'s set on the file as it was before the page retired a value does not bring it back: it is retired again', () => {
    const id = tuned({ size: [40, 0, 100, 1], gap: [8, 0, 20, 1] }, { size: 70 });
    const before = structuredClone(files.get(id));
    DialStore.updatePanel(id, id, { gap: [8, 0, 20, 1] }, undefined, options);
    // The agent read the file before the page wrote its retirement, and writes its copy with gap set.
    changedElsewhere(id, { ...before, values: { ...before.values, gap: 12 } });
    assert.deepEqual(DialStore.getValues(id), { gap: 12 }, 'the agent\'s value is taken');
    assert.deepEqual(files.get(id).values, { gap: 12 });
    assert.equal(files.get(id).retired.size.value, 70, 'size is retired again, not lost');
  });

  test('a file whose retired value this page declares and has no value for: the value comes back without an undo step', () => {
    const id = tuned({ size: [40, 0, 100, 1] }, {});
    while (DialStore.undo()) {}
    changedElsewhere(id, { ...files.get(id), values: {}, retired: { size: { value: 66, default: 40, control: { type: 'slider', min: 0, max: 100, step: 1 } } } });
    assert.equal(DialStore.getValues(id).size, 66);
    assert.equal(files.get(id).values.size, 66, 'and is written back as a value');
    assert.equal(DialStore.undo(), false);
  });

  test('a retirement written by a page still on the old code, after this page took the value back: this page writes it back once', () => {
    const control = { type: 'slider', min: 0, max: 100, step: 1 };
    const id = tuned({ size: [40, 0, 100, 1] }, { size: 70 });
    const retiring = { ...files.get(id), values: {}, defaults: {}, declared: { label: id, controls: {} }, retired: { size: { value: 70, default: 40, control } } };
    // The old page's write lands after this page registered with the new code.
    changedElsewhere(id, retiring);
    assert.equal(DialStore.getValues(id).size, 70, 'the page keeps showing it');
    assert.equal(files.get(id).values.size, 70, 'the file has it as a value again');
    assert.equal(files.get(id).retired, undefined, 'and nothing retired');
    // The old page is still open and retires it again: this page does not answer the same retirement twice.
    changedElsewhere(id, retiring);
    assert.equal(DialStore.getValues(id).size, 70);
    assert.deepEqual(files.get(id), retiring, 'the file is left to the page with the old code');
    // That page moves on to the new code and writes the value back; a later stale page retiring it again is answered.
    changedElsewhere(id, { ...retiring, values: { size: 70 }, defaults: { size: 40 }, retired: undefined });
    changedElsewhere(id, retiring);
    assert.equal(files.get(id).values.size, 70, 'a retirement after the file was clean again is written back');
    assert.equal(files.get(id).retired, undefined);
  });

  test('a value retired without its declaration (a file from before declared) comes back only as the same kind of data', () => {
    const id = `r${next++}`;
    files.set(id, { values: {}, defaults: {}, retired: { size: { value: 70, default: 40 }, mode: { value: 'big', default: 'small' } } });
    DialStore.registerPanel(id, id, { size: [40, 0, 100, 1], mode: [1, 0, 4, 1] }, undefined, options);
    assert.deepEqual(DialStore.getValues(id), { size: 70, mode: 1 });
    assert.deepEqual(Object.keys(files.get(id).retired), ['mode'], 'a string does not come back as a slider');
  });

  test('a page\'s first values (before it registers) already have the value that comes back', () => {
    const id = tuned({ size: [40, 0, 100, 1] }, { size: 70 });
    reload(id, {});
    DialStore.unregisterPanel(id);
    changedElsewhere(id, files.get(id));
    assert.equal(DialStore.getInitialValues(id, { size: [40, 0, 100, 1] }).size, 70);
  });

  console.log(`Retired values: ${passed} tests passed`);
} finally {
  console.warn = quiet;
}
