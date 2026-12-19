import { createDialKit } from 'mallestudio/vanilla';

// A Subject at both limits: Section "一" holds 12 controls, and it has 8 Sections.
const full = createDialKit('Full', {
  c1: [0, 0, 1],
  c2: [0, 0, 1],
  c3: [0, 0, 1],
  c4: [0, 0, 1],
  c5: [0, 0, 1],
  c6: [0, 0, 1],
  c7: [0, 0, 1],
  c8: [0, 0, 1],
  c9: [0, 0, 1],
  c10: [0, 0, 1],
  c11: [0, 0, 1],
  c12: [0, 0, 1],
  d1: [0, 0, 1],
  d2: [0, 0, 1],
  d3: [0, 0, 1],
  d4: [0, 0, 1],
  d5: [0, 0, 1],
  d6: [0, 0, 1],
  d7: [0, 0, 1],
  e: [0, 0, 1],
}, { id: 'full' });
full.subscribe(() => {});
