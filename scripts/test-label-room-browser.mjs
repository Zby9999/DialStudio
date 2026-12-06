// Run after npm run build. The label limits and the Section and Subject capacity are the sidebar as drawn (Issue #34):
// each limit is the room the narrowest place that kind of label is drawn leaves, measured in the showcase's workbench
// in headless Chrome (scripts/lib/sidebar-room.mjs), and a full Subject with one full Section open fits the panel at
// the smallest common window without scrolling. When the look changes, this fails until the numbers are calibrated
// again: run scripts/measure-sidebar.mjs, then update src/label-limits.ts, src/capacity.ts and docs/label-limits.md.
import assert from 'node:assert/strict';
import path from 'node:path';
import { capacityHeight, measureSidebar, VIEWPORTS } from './lib/sidebar-room.mjs';

const root = path.resolve(import.meta.dirname, '..');
const { LABEL_LIMITS, MAX_CONTROLS_PER_SECTION, MAX_SECTIONS_PER_SUBJECT } = await import(path.join(root, 'dist/store/index.js'));

const smallest = VIEWPORTS.reduce((a, b) => (b.height < a.height ? b : a));
const { viewports: [{ geometry, rooms }], subjectTitle } = await measureSidebar({
  viewports: [smallest],
  optionWidths: [LABEL_LIMITS.option, LABEL_LIMITS.option + 1],
});

let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failed++;
    console.log(`  ✗ ${name}\n    ${error.message.split('\n').join('\n    ')}`);
  }
}
const room = (place) => {
  assert.ok(rooms[place], `the showcase draws no ${place} label to measure`);
  return rooms[place].fits;
};
const where = (place) => `${rooms[place].subject} "${rooms[place].label}", ${rooms[place].note}`;

test('a control label: as wide as the narrowest control leaves room for (a select aside, which shares with its option)', () => {
  const places = Object.keys(rooms).filter((place) => place.startsWith('control/') && !place.startsWith('control/select@'));
  assert.ok(places.length, 'the showcase draws no control label to measure');
  const narrowest = places.reduce((a, b) => (rooms[b].fits < rooms[a].fits ? b : a));
  assert.equal(LABEL_LIMITS.control, room(narrowest), `narrowest: ${narrowest}, ${where(narrowest)}`);
});

test('an option label: the widest that still leaves a select room for a control label, and fits the dropdown', () => {
  const select = `control/select@${LABEL_LIMITS.option}`;
  assert.ok(room(select) >= LABEL_LIMITS.control, `with an option of ${LABEL_LIMITS.option}, a select leaves ${room(select)} for its label: ${where(select)}`);
  assert.ok(LABEL_LIMITS.option <= room('option'), `the dropdown holds ${room('option')}: ${where('option')}`);
  const wider = `control/select@${LABEL_LIMITS.option + 1}`;
  assert.ok(room(wider) < LABEL_LIMITS.control || LABEL_LIMITS.option === room('option'), `an option of ${LABEL_LIMITS.option + 1} still leaves ${room(wider)}: the limit could be wider`);
});

test('the name of one value of a pair: the room in the narrower track beside a four-character value', () => {
  assert.equal(LABEL_LIMITS.valueName, room('valueName'), where('valueName'));
});

test('a Section label: its title row', () => {
  assert.equal(LABEL_LIMITS.section, room('section'), where('section'));
});

test('a button label: one line of its button', () => {
  assert.equal(LABEL_LIMITS.button, room('button'), where('button'));
});

test('a Subject label: the title row of a panel outside the workbench', () => {
  assert.equal(LABEL_LIMITS.subject, subjectTitle.fits, `title row ${subjectTitle.row}px at ${subjectTitle.size}px`);
});

test(`capacity: a full Subject, with one full Section open and the rest closed, fits the panel at ${smallest.width}×${smallest.height}, and one more of either does not`, () => {
  const { usable } = capacityHeight(geometry, 0, 0);
  const height = (sections, controls) => capacityHeight(geometry, sections, controls).height;
  const facts = `a Section ${geometry.sectionBase}px + ${geometry.pitch}px a control, ${usable}px shown`;
  assert.ok(height(MAX_SECTIONS_PER_SUBJECT, MAX_CONTROLS_PER_SECTION) <= usable, `${height(MAX_SECTIONS_PER_SUBJECT, MAX_CONTROLS_PER_SECTION)}px: ${facts}`);
  assert.ok(height(MAX_SECTIONS_PER_SUBJECT + 1, MAX_CONTROLS_PER_SECTION) > usable, `one more Section still fits: ${facts}`);
  assert.ok(height(MAX_SECTIONS_PER_SUBJECT, MAX_CONTROLS_PER_SECTION + 1) > usable, `one more control still fits: ${facts}`);
});

console.log(failed ? `\n✗ ${failed} failed` : '\n✓ label limits and capacity match the sidebar as drawn');
process.exit(failed ? 1 : 0);
