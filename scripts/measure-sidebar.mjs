// Prints the sidebar as measured (scripts/lib/sidebar-room.mjs), beside the label limits and capacity it calibrates
// (Issue #34). Run it after a change to the look, then update docs/label-limits.md and the constants it names.
//
//   npm run build && node scripts/measure-sidebar.mjs [--json]
import path from 'node:path';
import { measureSidebar } from './lib/sidebar-room.mjs';

const root = path.resolve(import.meta.dirname, '..');
const { LABEL_LIMITS, MAX_CONTROLS_PER_SECTION, MAX_SECTIONS_PER_SUBJECT } = await import(path.join(root, 'dist/store/index.js'));

const result = await measureSidebar({ optionWidths: [4, LABEL_LIMITS.option, LABEL_LIMITS.option + 1] });
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

for (const { viewport, geometry, rooms } of result.viewports) {
  console.log(`\n${viewport.width}×${viewport.height}`);
  console.log(`  ${JSON.stringify(geometry)}`);
  for (const [place, room] of Object.entries(rooms).sort()) {
    console.log(`  ${place.padEnd(18)} ${String(room.fits).padStart(2)} CJK  (${room.subject} "${room.label ?? ''}": ${room.note})`);
  }
  const usable = geometry.visible - geometry.bottomPadding;
  const needed = MAX_SECTIONS_PER_SUBJECT * geometry.sectionBase + MAX_CONTROLS_PER_SECTION * geometry.pitch;
  console.log(`  capacity: ${MAX_SECTIONS_PER_SUBJECT} Sections × ${geometry.sectionBase}px + ${MAX_CONTROLS_PER_SECTION} controls × ${geometry.pitch}px = ${needed}px, of ${usable}px shown`);
}
const title = result.subjectTitle;
console.log(`\nSubject title on a lone panel: ${title.fits} CJK at ${title.size}px (title row ${title.row}px)`);
console.log(`\nLABEL_LIMITS: ${JSON.stringify(LABEL_LIMITS)}`);
