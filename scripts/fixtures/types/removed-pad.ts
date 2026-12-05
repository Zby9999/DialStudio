// Type-level checks for declarations, compiled by scripts/test-declaration-types.mjs. Each @ts-expect-error line
// must fail to type-check; if it ever compiles, tsc reports the unused directive and the test fails.
import { useDialKit } from '../../../src/index';
import { createDialKit } from '../../../src/vanilla/index';

// The XY pad was removed (#56); declaring one is a type error in React and in vanilla.
// @ts-expect-error: no control has type 'pad'
useDialKit('Hero', { offset: { type: 'pad' } }, { id: 'hero' });
// @ts-expect-error: no control has type 'pad'
createDialKit('Card', { anchor: { type: 'pad', x: [0, -1, 1] } }, { id: 'card' });

// Its replacement, a pair of two values read by their own keys, compiles.
const hero = useDialKit('Hero', { offset: { type: 'pair', of: { offsetX: [0, -1, 1, 0.01], offsetY: [0, -1, 1, 0.01] } } }, { id: 'hero' });
const x: number = hero.offsetX;
void x;
