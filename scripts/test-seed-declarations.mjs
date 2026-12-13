// Invalid declarations fail before a workbench can offer any controls.
import assert from 'node:assert/strict';
import { createDialKit } from '../dist/vanilla/index.js';

const declare = config => createDialKit('Print', config, { id: 'print' });
assert.throws(() => declare({ a: { type: 'seed' }, b: { type: 'seed' } }), /only one Seed/);
for (const value of [1.25, -2147483649, 2147483648, NaN, Infinity, '12', null]) {
  assert.throws(() => declare({ pattern: { type: 'seed', default: value } }), /integer/);
}
for (const value of [-2147483648, 0, 2147483647]) {
  const print = createDialKit('Print', { pattern: { type: 'seed', default: value } }, { id: 'print' + Math.abs(value) });
  assert.equal(print.values.pattern, value);
  print.destroy();
}
console.log('Seed declarations reject duplicates and invalid defaults and accept both int32 limits.');
