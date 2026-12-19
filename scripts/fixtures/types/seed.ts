import { useDialKitController, type SeedConfig } from '../../../src/index';
import { createDialKit } from '../../../src/vanilla/index';

const pattern: SeedConfig = { type: 'seed', default: -2 };
const ink = useDialKitController('Ink', { pattern }, { id: 'ink' });
const paper = createDialKit('Paper', { palette: { type: 'seed' } }, { id: 'paper' });
const selection: number[] = [ink.values.pattern, paper.values.palette];
ink.setValues({ pattern: selection[1] });
// @ts-expect-error a Seed is numeric, even with no default
paper.setValues({ palette: 'blue' });
// @ts-expect-error a Seed default must be numeric
createDialKit('Cover', { choice: { type: 'seed', default: '1' } }, { id: 'cover' });

import type { SeedRule, SeedRules, SeedPatch, SeedRulesFor, SeedRuleValue, SeedDerive } from '../../../src/vanilla/index';
import type { SeedConfig as StoreSeed } from 'mallestudio/store';
const controls = {
  size: [1, 0, 10], visible: false, pattern,
  padding: { type: 'pair', of: { left: 0, right: 0 } },
  upload: { type: 'image' }, run: { type: 'action' },
} as const;
const rule: SeedRule = { min: 1, max: 5 };
const rules: SeedRulesFor<typeof controls> = { size: rule, left: true };
const patch: SeedPatch<typeof controls> = { visible: true, right: 2 };
const sharedRules: SeedRules = rules;
const value: SeedRuleValue = 3;
const derive: SeedDerive = seed => ({ ...patch, size: seed || value });
const next: StoreSeed = { type: 'seed', rules: sharedRules, derive };
// @ts-expect-error the lock is not a value target
const badPair: SeedPatch<typeof controls> = { padding: true };
// @ts-expect-error an upload-only image has no candidates
const badImage: SeedRulesFor<typeof controls> = { upload: true };
// @ts-expect-error a toggle cannot use a numeric range
const badRange: SeedRulesFor<typeof controls> = { visible: { min: 0 } };
