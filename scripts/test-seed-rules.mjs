// Public vanilla declarations, independent v1 vectors from #161.
import assert from 'node:assert/strict';
import { createDialKit } from '../dist/vanilla/index.js';

let serial = 0;
function generate(seed, controls, rules, derive) {
  const kit = createDialKit('Print', { ...controls, pattern: { type: 'seed', default: seed, rules, derive } }, { id: 'print' + ++serial });
  try { return { ...kit.values }; } finally { kit.destroy(); }
}
for (const [seed, size] of [[0, 77], [7, 50], [8, 41], [-1, 77], [-2147483648, 96], [2147483647, 41]]) {
  assert.equal(generate(seed, { size: [10, 0, 99, 1] }, { size: true }).size, size);
}
for (const [seed, size] of [[7, 38], [8, 32], [9, 44], [-1, 24], [-2147483648, 36], [2147483647, 22]]) {
  assert.equal(generate(seed, { size: [10, 0, 99, 1] }, { size: { min: 20, max: 44, step: 2 } }).size, size);
}
assert.equal(generate(7, { 大小: [0, 0, 99, 1] }, { 大小: true }).大小, 98);
assert.equal(generate(-1, { size: [0, 0, 2147483648, 1] }, { size: true }).size, 1809585709);
assert.equal(generate(7, { size: [0, 0, 1, 0.01] }, { size: { exclude: [0] } }).size, 0.51);

const controls = {
  size: [10, 0, 99, 1], visible: false,
  padding: { type: 'pair', of: { left: 2, right: 2 }, range: [0, 50, 1], lock: 'locked' },
  ink: { type: 'color', tokens: ['--brand'] }, caption: { type: 'text' },
  image: { type: 'image', options: ['a', { value: 'b', label: 'B' }] },
  upload: { type: 'image' }, button: { type: 'action' },
  font: { type: 'select', options: ['a', 'b'] }, motion: { type: 'spring' },
};
const motion = { type: 'easing', duration: 1, ease: [0, 0, 1, 1] };
const one = value => ({ oneOf: [value] });
const rules = {
  visible: { exclude: [false] }, left: one(21), ink: one('var(--brand)'), caption: one('hello'),
  image: { exclude: ['a'] }, font: { oneOf: ['a', 'b'], exclude: ['b'] }, motion: one(motion),
  size: { min: 20, max: 44, step: 2, exclude: [24] },
};
const values = generate(7, controls, rules, s => ({ size: 24, right: s }));
assert.deepEqual([values.visible, values.left, values.right, values.ink, values.caption, values.image, values.font, values.size],
  [true, 7, 7, 'var(--brand)', 'hello', 'b', 'a', 24]);
assert.deepEqual(values.motion, motion);
assert.notEqual(values.motion.ease, motion.ease);
for (const invalid of [
  ...['missing', 'other.size', 'padding', 'pattern', 'upload', 'button', 'ink', 'caption', 'motion'].map(key => ({ [key]: true })),
  { left: true, right: true }, { size: { min: 30, max: 29 } }, { size: { step: 0.33 } },
  { size: { min: 2, oneOf: [3] } }, { size: one(100) }, { font: one('z') }, { visible: one(1) },
  { visible: { exclude: [true, false] } }, { caption: { oneOf: [] } }, { ink: one('var(--other)') },
  { ink: one('var(--dial-test)') }, { motion: one({ type: 'easing', duration: 1 }) }, null, [],
]) assert.throws(() => generate(7, controls, invalid), /Seed/);
assert.throws(() => generate(7, { size: [0, 0, 4294967296, 1] }, { size: true }), /Seed/);
for (const derive of [() => { throw Error('broken'); }, async () => ({}), () => [], () => ({ left: 3, right: 5, size: 'bad' })]) {
  const result = generate(7, controls, { left: one(20), size: true }, derive);
  assert.deepEqual([result.left, result.right, result.size], [20, 20, 50]);
}

// Vanilla lifecycle and public default readers. Browser gestures are tested separately.
const { DialStore } = await import('../dist/store/index.js');
const config = n => ({
  pattern: { type: 'seed', default: 7, rules: { size: true }, derive: s => ({ gap: s + n }) },
  size: [10, 0, 99, 1], gap: [20, 0, 99, 1],
});
const print = createDialKit('Print', config(1), { id: 'sheet' });
assert.deepEqual(DialStore.getDefaults('sheet'), { pattern: 7, size: 10, gap: 20 });
assert.deepEqual(DialStore.getEffectiveDefaults('sheet'), { pattern: 7, size: 50, gap: 8 });
print.setValues({ pattern: 8 });
assert.deepEqual(print.values, { pattern: 8, size: 41, gap: 9 });
print.setValues({ size: 10 });
print.setValues({ pattern: 8 });
print.updateConfig(config(10));
assert.deepEqual(print.values, { pattern: 8, size: 10, gap: 18 });
let notified = 0;
print.subscribe(() => notified++, false);
print.updateConfig(config(10));
assert.equal(notified, 0);
print.setValues({ pattern: 7 });
assert.equal(DialStore.getSeeds().find(s => s.id === 'sheet').value, 7);
assert.deepEqual(print.values, { pattern: 7, size: 50, gap: 17 });
print.setValues({ pattern: 8 });
assert.deepEqual(print.values, { pattern: 8, size: 10, gap: 18 });
print.resetValues();
assert.deepEqual(print.values, { pattern: 8, size: 41, gap: 18 });
print.destroy();
assert.equal(Object.is(generate(-0, controls, { size: true }).pattern, -0), false);
assert.throws(() => generate(0, controls, { visible: {} }), /Seed/);
assert.throws(() => generate(0, controls, { size: { oneOf: [2], min: 1 } }), /Seed/);
