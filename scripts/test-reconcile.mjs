// Run after npm run build. When the code's defaults, ranges, options or controls change, what a Subject's file
// keeps (Ticket #6): untouched values follow the new default, tuned values are kept (clamped to a narrowed range
// and snapped to its step), values that no longer fit go back to the default, and values of removed controls leave
// the file. Drives the page's store directly through its public interface, with an in-memory Subject-file bridge
// in place of the dev server's (the boundary the store talks to), for every control type, on both ways new code
// arrives: a page opened after the edit (registration reads the file) and a hot update (the page is open).
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');

// The dev server's bridge, kept in memory: what `read` returns is what the last `write` (or the test) put there.
const files = new Map();
globalThis[Symbol.for('dialstudio.subjectFiles')] = {
  read: (subject) => (files.has(subject) ? structuredClone(files.get(subject)) : null),
  write: (subject, file) => files.set(subject, structuredClone(file)),
  subscribe: () => () => {},
};
const { DialStore } = await import(path.join(root, 'dist/store/index.js'));
const quiet = console.warn;
console.warn = () => {};

let next = 0;
/** A Subject whose file was left by an earlier run of the page, opened again after the code changed. */
function reopen(previous, config) {
  const id = `s${next++}`;
  files.set(id, structuredClone(previous));
  DialStore.registerPanel(id, id, config, undefined, { retainOnUnmount: true });
  return { id, file: () => files.get(id), values: () => DialStore.getValues(id) };
}
/** A Subject open on the page, then hot-updated to `after`. */
function hotUpdate(before, tune, after) {
  const id = `s${next++}`;
  DialStore.registerPanel(id, id, before, undefined, { retainOnUnmount: true });
  DialStore.updateValues(id, tune);
  DialStore.updatePanel(id, id, after, undefined, { retainOnUnmount: true });
  return { id, file: () => files.get(id), values: () => DialStore.getValues(id) };
}

const spring = { type: 'spring', visualDuration: 0.3, bounce: 0.2 };
const springLater = { type: 'spring', visualDuration: 0.5, bounce: 0.1 };
const tunedSpring = { type: 'spring', visualDuration: 0.8, bounce: 0.4 };
const easing = { type: 'easing', duration: 0.3, ease: [0.4, 0, 0.2, 1] };

try {
  // 1. An untouched control follows a new default in the code, for every type.
  {
    const s = reopen(
      {
        values: { size: 40, on: false, mode: 'a', ink: '#000000', photo: '/one.png', title: 'Hi', motion: spring, padLeft: 16, padRight: 16 },
        defaults: { size: 40, on: false, mode: 'a', ink: '#000000', photo: '/one.png', title: 'Hi', motion: spring, padLeft: 16, padRight: 16 },
      },
      {
        size: [50, 0, 100, 1],
        on: true,
        mode: { type: 'select', options: ['a', 'b'], default: 'b' },
        ink: { type: 'color', default: '#ff0000' },
        photo: { type: 'image', options: ['/one.png', '/two.png'], default: '/two.png' },
        title: { type: 'text', default: 'Hello' },
        motion: springLater,
        padding: { type: 'pair', of: { padLeft: 20, padRight: 24 }, range: [0, 64, 1] },
      },
    );
    const expected = { size: 50, on: true, mode: 'b', ink: '#ff0000', photo: '/two.png', title: 'Hello', motion: springLater, padLeft: 20, padRight: 24 };
    assert.deepEqual(s.values(), expected, 'untouched values follow the new defaults');
    assert.deepEqual(s.file().values, expected, 'and the file holds them');
    assert.deepEqual(s.file().defaults, expected, 'with the new defaults to reconcile against next time');
  }

  // 2. A tuned control keeps its value when the default changes, for every type.
  {
    const tuned = { size: 70, on: true, mode: 'c', ink: '#00ff00', photo: 'data:image/png;base64,AAAA', title: 'Mine', motion: tunedSpring, padLeft: 30, padRight: 40 };
    const s = reopen(
      {
        values: tuned,
        defaults: { size: 40, on: false, mode: 'a', ink: '#000000', photo: '/one.png', title: 'Hi', motion: spring, padLeft: 16, padRight: 16 },
      },
      {
        size: [50, 0, 100, 1],
        on: false,
        mode: { type: 'select', options: ['a', 'b', 'c'], default: 'b' },
        ink: { type: 'color', default: '#ff0000' },
        photo: { type: 'image', options: ['/one.png', '/two.png'], default: '/two.png' },
        title: { type: 'text', default: 'Hello' },
        motion: springLater,
        padding: { type: 'pair', of: { padLeft: 20, padRight: 24 }, range: [0, 64, 1] },
      },
    );
    assert.deepEqual(s.values(), tuned, 'tuned values are kept when defaults change');
    assert.deepEqual(s.file().values, tuned);
  }

  // 3. A narrowed range clamps a tuned value into it and snaps it to the new step; so does a pair, value by value.
  {
    const s = reopen(
      { values: { high: 90, between: 37, x: 80, y: -40 }, defaults: { high: 10, between: 10, x: 0, y: 0 } },
      {
        high: [10, 0, 60, 5],
        between: [10, 0, 60, 5],
        position: { type: 'pair', of: { x: [0, -50, 50, 10], y: [0, -20, 20, 1] } },
      },
    );
    assert.deepEqual(s.values(), { high: 60, between: 35, x: 50, y: -20 }, 'clamped to the new range and snapped to the step');
    assert.deepEqual(s.file().values, { high: 60, between: 35, x: 50, y: -20 });
  }

  // 4. A locked pair stays equal after reconciling: both values clamp to the narrowed shared range.
  {
    const s = reopen(
      { values: { padding: true, padLeft: 50, padRight: 50 }, defaults: { padding: false, padLeft: 16, padRight: 16 } },
      { padding: { type: 'pair', of: { padLeft: 16, padRight: 16 }, range: [0, 32, 4], lock: 'unlocked' } },
    );
    assert.deepEqual(s.values(), { padding: true, padLeft: 32, padRight: 32 }, 'a locked pair is clamped and stays equal');
  }

  // 5. A dropdown whose chosen option was removed goes back to the default; one whose option remains keeps it.
  {
    const s = reopen(
      { values: { gone: 'c', kept: 'b' }, defaults: { gone: 'a', kept: 'a' } },
      {
        gone: { type: 'select', options: ['a', 'b'], default: 'a' },
        kept: { type: 'select', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], default: 'a' },
      },
    );
    assert.deepEqual(s.values(), { gone: 'a', kept: 'b' });
    assert.deepEqual(s.file().values, { gone: 'a', kept: 'b' });
  }

  // 6. A value whose type no longer fits the control (it became another type) goes back to the default.
  {
    const s = reopen(
      { values: { size: 70, label: true, motion: tunedSpring }, defaults: { size: 40, label: false, motion: spring } },
      { size: { type: 'text', default: 'big' }, label: [3, 0, 10, 1], motion: [1, 0, 2, 0.1] },
    );
    assert.deepEqual(s.values(), { size: 'big', label: 3, motion: 1 });
  }

  // 7. A color token reference: kept while the code still offers that token, back to the default once the
  //    control's declared tokens no longer include it. Without declared tokens it is kept (the page decides).
  {
    const s = reopen(
      {
        values: { dropped: 'var(--old)', offered: 'var(--brand)', open: 'var(--old)' },
        defaults: { dropped: '#000000', offered: '#000000', open: '#000000' },
      },
      {
        dropped: { type: 'color', default: '#000000', tokens: ['--brand'] },
        offered: { type: 'color', default: '#000000', tokens: ['--brand', '--ink'] },
        open: { type: 'color', default: '#000000' },
      },
    );
    assert.deepEqual(s.values(), { dropped: '#000000', offered: 'var(--brand)', open: 'var(--old)' });
  }

  // 8. A control removed from the code leaves no value (and no default) in the file.
  {
    const s = reopen(
      { values: { size: 70, gone: 5, goneLeft: 1, goneRight: 2 }, defaults: { size: 40, gone: 1, goneLeft: 0, goneRight: 0 } },
      { size: [40, 0, 100, 1] },
    );
    assert.deepEqual(s.file().values, { size: 70 }, 'values of removed controls are cleaned from the file');
    assert.deepEqual(s.file().defaults, { size: 40 });
  }

  // 9. The same rules on a hot update, with the page open.
  {
    const s = hotUpdate(
      { untouched: [40, 0, 100, 1], tuned: [40, 0, 100, 1], mode: { type: 'select', options: ['a', 'b', 'c'], default: 'a' }, gone: 'x' },
      { tuned: 90, mode: 'c' },
      { untouched: [50, 0, 100, 1], tuned: [40, 0, 60, 5], mode: { type: 'select', options: ['a', 'b'], default: 'a' } },
    );
    assert.deepEqual(s.values(), { untouched: 50, tuned: 60, mode: 'a' });
    assert.deepEqual(s.file().values, { untouched: 50, tuned: 60, mode: 'a' });
    assert.equal(DialStore.undo(), true, 'the user\'s own changes are still one undo step');
    assert.deepEqual(s.values(), { untouched: 50, tuned: 40, mode: 'a' }, 'undo puts back what the user changed, clamped');
  }

  // 10. Reconciling is not a change of the user's: it adds no undo step.
  {
    const id = `s${next++}`;
    DialStore.registerPanel(id, id, { size: [40, 0, 100, 1] }, undefined, { retainOnUnmount: true });
    while (DialStore.undo()) {}
    DialStore.updatePanel(id, id, { size: [50, 0, 100, 1] }, undefined, { retainOnUnmount: true });
    assert.equal(DialStore.getValues(id).size, 50);
    assert.equal(DialStore.undo(), false, 'following a new default is not undoable');
    files.set(`s${next}`, { values: { size: 40 }, defaults: { size: 40 } });
    DialStore.registerPanel(`s${next}`, `s${next}`, { size: [60, 0, 100, 1] }, undefined, { retainOnUnmount: true });
    next++;
    assert.equal(DialStore.undo(), false, 'reconciling a file on open is not undoable');
  }

  // 11. A control removed and put back while the page stays open (an edit and its undo in the editor) gets its tuned
  //     value back, though the file dropped it in between.
  {
    const id = `s${next++}`;
    const config = { size: [40, 0, 100, 1], other: [1, 0, 10, 1] };
    DialStore.registerPanel(id, id, config, undefined, { retainOnUnmount: true });
    DialStore.updateValues(id, { size: 77 });
    DialStore.updatePanel(id, id, { other: [1, 0, 10, 1] }, undefined, { retainOnUnmount: true });
    assert.deepEqual(files.get(id).values, { other: 1 }, 'the removed control left the file');
    DialStore.updatePanel(id, id, config, undefined, { retainOnUnmount: true });
    assert.equal(DialStore.getValues(id).size, 77, 'putting the control back restores its tuned value');
    assert.deepEqual(files.get(id).values, { size: 77, other: 1 });
    // Put back as another type, the old value does not fit and the default is used.
    DialStore.updatePanel(id, id, { other: [1, 0, 10, 1] }, undefined, { retainOnUnmount: true });
    DialStore.updatePanel(id, id, { size: { type: 'text', default: 'x' }, other: [1, 0, 10, 1] }, undefined, { retainOnUnmount: true });
    assert.equal(DialStore.getValues(id).size, 'x');
  }

  // 12. The page's bridge to the dev server (src/vite/client.ts, the Vite and proxy hosts alike): a cleanup still
  //     waiting to be written when an agent's `dialstudio set` lands is merged with it, and the removed control's
  //     value does not come back from the agent's copy of the file.
  {
    const bundled = await build({ entryPoints: [path.join(root, 'src/vite/client.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral', logLevel: 'silent' });
    const { subjectBridgeCode } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
    const before = { values: { size: 70, gone: 5 }, defaults: { size: 40, gone: 1 } };
    const sent = [];
    const handlers = new Map();
    const timers = [];
    const sandbox = {
      channel: { send: (event, data) => sent.push(data), on: (event, listener) => handlers.set(event, listener) },
      window: { addEventListener() {} },
      setTimeout: (fn) => timers.push(fn),
      clearTimeout() {},
      console,
    };
    const context = vm.createContext(sandbox);
    vm.runInContext(subjectBridgeCode({ hero: JSON.stringify(before) }), context);
    const bridge = vm.runInContext('globalThis', context)[Symbol.for('dialstudio.subjectFiles')];
    const heard = [];
    bridge.subscribe((subject, file) => heard.push(file));
    // The page registered the Subject after the control was removed: its cleaned file waits for the next write.
    bridge.write('hero', { values: { size: 70 }, defaults: { size: 40 } });
    // Before it goes, an agent sets the size on the file as it was.
    const theirs = { values: { size: 90, gone: 5 }, defaults: { size: 40, gone: 1 } };
    handlers.get('dialstudio:subject-changed')({ work: 'default', from: null, subject: 'hero', text: JSON.stringify(theirs) });
    assert.deepEqual(JSON.parse(JSON.stringify(heard.at(-1))), { values: { size: 90 }, defaults: { size: 40 } }, 'the agent\'s value is taken, the removed control stays out');
    for (const run of timers.splice(0)) run();
    assert.deepEqual(JSON.parse(sent.at(-1).text), { values: { size: 90 }, defaults: { size: 40 } }, 'and the file written next has no value for it');
  }

  console.log('Reconcile: defaults follow, tuned values kept and clamped, removed options and controls cleaned, for every control type');
} finally {
  console.warn = quiet;
}
