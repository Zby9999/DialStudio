// The checks every command that names or places something runs before it writes anything. One place, so the
// limits still to come plug in here and every command gets them at once:
//
//   - label length by rendered width (Ticket #11): checkLabel
//   - Section and Subject capacity, MAX_CONTROLS_PER_SECTION and MAX_SECTIONS_PER_SUBJECT (Ticket #10): checkPlacement,
//     checkCapacity
//
// Each check throws a CommandError with one actionable sentence; nothing is written when one fails.
import { CommandError } from './subjects';
import type { SectionData } from '../store/structure';

/** What a label names, so a limit can differ by kind (a button's label is shorter than a control's). */
export type LabelKind = 'subject' | 'section' | 'control' | 'button' | 'option';

const NAMES: Record<LabelKind, string> = { subject: 'the Subject label', section: 'the Section label', control: 'the label', button: 'the label', option: 'an option label' };

/** A label as people will see it. `where` prefixes the message (`hero.gap`). */
export function checkLabel(kind: LabelKind, label: string, where: string): string {
  if (!label.trim()) throw new CommandError(`${where}: ${NAMES[kind]} is empty`);
  if (/[\r\n]/.test(label)) throw new CommandError(`${where}: ${NAMES[kind]} is on more than one line`);
  return label;
}

/** The most controls one Section holds. Calibrated later against the sidebar as drawn (Spec: 分组与容量). */
export const MAX_CONTROLS_PER_SECTION = 12;
/** The most Sections one Subject holds. */
export const MAX_SECTIONS_PER_SUBJECT = 8;

/** A control about to join a Subject, in `section` (a Section label) or in no Section. */
export function checkPlacement(subject: { key: string; sections: SectionData[] }, section: string | null, control: string): void {
  if (section === null) return;
  const after = subject.sections.map((entry) => ({ ...entry, controls: entry.controls.filter((key) => key !== control) }));
  const target = after.find((entry) => entry.label === section);
  if (target) target.controls.push(control);
  else after.push({ label: section, controls: [control] });
  checkCapacity(subject.key, subject.sections, after, `${subject.key}.${control}`, 1);
}

/**
 * A change to a Subject's Sections, as the sidebar shows them before and after it. Refused when it leaves a Section
 * with more than MAX_CONTROLS_PER_SECTION controls, or the Subject with more than MAX_SECTIONS_PER_SUBJECT Sections,
 * and has made that one fuller: a Subject already over a limit (a hand-edited file) can still be emptied out.
 * `where` prefixes the message; `moved` is how many controls the change places.
 */
export function checkCapacity(subject: string, before: SectionData[], after: SectionData[], where: string, moved: number): void {
  const it = moved === 1 ? 'it' : 'them';
  for (const section of after) {
    const was = before.find((entry) => entry.label === section.label)?.controls.length ?? 0;
    if (section.controls.length > MAX_CONTROLS_PER_SECTION && section.controls.length > was) {
      throw new CommandError(`${where}: Section "${section.label}" of ${subject} already has ${Math.max(was, section.controls.length - moved)} controls, the most a Section holds; put ${it} in another Section, or move one out first`);
    }
  }
  if (after.length > MAX_SECTIONS_PER_SUBJECT && after.length > before.length) {
    throw new CommandError(`${where}: ${subject} already has ${before.length} Sections, the most a Subject holds; put ${it} in one of them`);
  }
}

/** `full` when at a limit, `over` when past it (a hand-edited file), else null: for `list`. */
export function capacity(count: number, max: number): 'full' | 'over' | null {
  return count > max ? 'over' : count === max ? 'full' : null;
}
