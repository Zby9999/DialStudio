// Run after npm run build. The page's half of the Subject-file bridge (subjectBridgeCode in src/vite/client.ts, the
// Vite and proxy hosts alike), run in a sandbox with a fake channel to the dev server: when an agent's
// `mallestudio set` lands while the page's cleanup of a removed control (Ticket #6) is still waiting to be written,
// the two are merged and the removed control's value does not come back from the agent's copy of the file, even when
// the agent set that very control (it is no longer declared, so there is nothing for its value to apply to).
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const bundled = await build({ entryPoints: [path.join(root, 'src/vite/client.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral', logLevel: 'silent' });
const { subjectBridgeCode } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
const before = { values: { size: 70, gone: 5 }, defaults: { size: 40, gone: 1 } };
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
vm.runInContext(subjectBridgeCode({ hero: JSON.stringify(before) }), context);
const bridge = vm.runInContext('globalThis', context)[Symbol.for('dialstudio.subjectFiles')];
const heard = [];
bridge.subscribe((subject, file) => heard.push(file));
// The page registered the Subject after the control was removed: its cleaned file waits for the next write.
bridge.write('hero', { values: { size: 70 }, defaults: { size: 40 } });
// Before it goes, an agent sets the size on the file as it was.
const theirs = { values: { size: 90, gone: 9 }, defaults: { size: 40, gone: 1 } };
handlers.get('dialstudio:subject-changed')({ work: 'default', from: null, subject: 'hero', text: JSON.stringify(theirs) });
assert.deepEqual(JSON.parse(JSON.stringify(heard.at(-1))), { values: { size: 90 }, defaults: { size: 40 } }, 'the agent\'s value is taken, the removed control stays out');
for (const run of timers.splice(0)) run();
assert.deepEqual(JSON.parse(sent.at(-1).text), { values: { size: 90 }, defaults: { size: 40 } }, 'and the file written next has no value for it');

console.log('Subject bridge: a removed control stays out of the file when an agent writes before the page\'s cleanup');
