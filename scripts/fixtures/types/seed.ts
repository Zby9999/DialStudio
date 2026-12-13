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
