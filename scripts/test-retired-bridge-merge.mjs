// Run after npm run build. The page's half of the Subject-file bridge (subjectBridgeCode in src/vite/client.ts, the
// Vite and proxy hosts alike), run in a sandbox with a fake channel to the dev server: a change made elsewhere that
// lands while the page's own write is still waiting is merged with it entry by entry in `retired` (issue #74), as it
// is value by value: the page's retirement survives an agent's `set` on the file as it was, an agent's
// `mallestudio discard` survives the page's write, and a value the page took back does not stay retired.
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const bundled = await build({ entryPoints: [path.join(root, 'src/vite/client.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral', logLevel: 'silent' });
const { subjectBridgeCode } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

const slider = { type: 'slider', min: 0, max: 100, step: 1 };
const retiredSize = { size: { value: 70, default: 40, control: slider } };
const retiredGap = { gap: { value: 15, default: 8, control: slider } };

/** A page whose bridge read `disk`; returns its bridge, what it heard and a way to make changes land. */
function page(disk) {
  const sent = [];
  const handlers = new Map();
  const timers = [];
  const sandbox = {
    channel: { send: (event, data) => { if (event === 'dialstudio:subject-write') sent.push(data); }, on: (event, listener) => handlers.set(event, listener), ready() {} },
    window: { addEventListener() {} },
    setTimeout: (fn) => timers.push(fn),
    clearTimeout() {},
    console,
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(subjectBridgeCode({ hero: JSON.stringify(disk) }), context);
  const bridge = vm.runInContext('globalThis', context)[Symbol.for('dialstudio.subjectFiles')];
  const heard = [];
  bridge.subscribe((subject, file) => heard.push(JSON.parse(JSON.stringify(file))));
  return {
    bridge,
    heard,
    elsewhere: (file) => handlers.get('dialstudio:subject-changed')({ work: 'default', from: null, subject: 'hero', text: JSON.stringify(file) }),
    flushed: () => {
      for (const run of timers.splice(0)) run();
      return JSON.parse(sent.at(-1).text);
    },
  };
}

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

test('the page retires a value while an agent sets another on the file as it was: both stay', () => {
  const p = page({ values: { size: 70, gap: 8 }, defaults: { size: 40, gap: 8 } });
  p.bridge.write('hero', { values: { gap: 8 }, defaults: { gap: 8 }, retired: retiredSize });
  p.elsewhere({ values: { size: 70, gap: 12 }, defaults: { size: 40, gap: 8 } });
  const expected = { values: { gap: 12 }, defaults: { gap: 8 }, retired: retiredSize };
  assert.deepEqual(p.heard.at(-1), expected);
  assert.deepEqual(p.flushed(), expected);
});

test('an agent discards a retired value while the page writes a value: the discard stays', () => {
  const p = page({ values: { gap: 8 }, defaults: { gap: 8 }, retired: { ...retiredSize, ...retiredGap } });
  p.bridge.write('hero', { values: { gap: 9 }, defaults: { gap: 8 }, retired: { ...retiredSize, ...retiredGap } });
  p.elsewhere({ values: { gap: 8 }, defaults: { gap: 8 }, retired: retiredGap });
  const expected = { values: { gap: 9 }, defaults: { gap: 8 }, retired: retiredGap };
  assert.deepEqual(p.heard.at(-1), expected);
  assert.deepEqual(p.flushed(), expected);
});

test('the page takes a retired value back while an agent writes: it does not stay retired', () => {
  const p = page({ values: { gap: 8 }, defaults: { gap: 8 }, retired: retiredSize });
  p.bridge.write('hero', { values: { gap: 8, size: 70 }, defaults: { gap: 8, size: 40 } });
  p.elsewhere({ values: { gap: 12 }, defaults: { gap: 8 }, retired: retiredSize });
  const expected = { values: { gap: 12, size: 70 }, defaults: { gap: 8, size: 40 } };
  assert.deepEqual(p.heard.at(-1), expected);
  assert.deepEqual(p.flushed(), expected);
});

console.log(`Subject bridge, retired values: ${passed} tests passed`);
