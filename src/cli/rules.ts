// The checks every command that names or places something runs before it writes anything. One place, so the
// limits still to come plug in here and every command gets them at once:
//
//   - label width as rendered (Ticket #11) and a Subject label in English (Ticket #64): checkLabel, with the rules in
//     src/label-limits.ts
//   - Section and Subject capacity, MAX_CONTROLS_PER_SECTION and MAX_SECTIONS_PER_SUBJECT (Ticket #10): checkPlacement,
//     checkCapacity
//   - no playback button: play, pause and replay belong in the play bar (Ticket #24): checkButton
//
// Each check throws a CommandError with one actionable sentence; nothing is written when one fails.
import { CommandError } from './subjects';
import type { SectionData } from '../store/structure';
import { isPlaybackName, PLAYBACK_BUTTON_REFUSAL } from '../playbar/names';
import { estimateLabelWidth, isOverLimit, notEnglishMessage, overLimitMessage, type LabelKind } from '../label-limits';

export type { LabelKind } from '../label-limits';

const NAMES: Record<LabelKind, string> = { subject: 'the Subject label', section: 'the Section label', control: 'the label', button: 'the label', option: 'an option label', valueName: 'the name of the value' };

/**
 * A label as people will see it: one line, not empty, in characters its kind allows (a Subject's in English), and no
 * wider than LABEL_LIMITS allows for its kind (by estimateLabelWidth, since there is no browser here). `where`
 * prefixes the message (`hero.gap`); for a Subject it is the Subject's key. `hint` says how to put the explanation
 * in the hint instead, for things that have one: given the label, it returns the command or flag to write
 * (`--hint "<label>"`).
 */
export function checkLabel(kind: LabelKind, label: string, where: string, hint?: (label: string) => string): string {
  if (!label.trim()) throw new CommandError(`${where}: ${NAMES[kind]} is empty`);
  if (/[\r\n]/.test(label)) throw new CommandError(`${where}: ${NAMES[kind]} is on more than one line`);
  const notEnglish = notEnglishMessage(kind, label, where);
  if (notEnglish) throw new CommandError(`${where}: ${notEnglish}`);
  const width = estimateLabelWidth(label);
  if (isOverLimit(kind, width)) throw new CommandError(`${where}: ${overLimitMessage(kind, label, width, hint?.(label))}`);
  return label;
}

/** The most controls one Section holds. Calibrated later against the sidebar as drawn (Spec #2, its part on Sections and capacity; see #34). */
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
 * `where` prefixes the message; `placed` is how many controls the change places, for "it" or "them".
 */
export function checkCapacity(subject: string, before: SectionData[], after: SectionData[], where: string, placed: number): void {
  const it = placed === 1 ? 'it' : 'them';
  for (const section of after) {
    const was = before.find((entry) => entry.label === section.label)?.controls.length ?? 0;
    const now = section.controls.length;
    if (now <= MAX_CONTROLS_PER_SECTION || now <= was) continue;
    throw new CommandError(was >= MAX_CONTROLS_PER_SECTION
      ? `${where}: Section "${section.label}" of ${subject} already has ${was} controls, the most a Section holds; put ${it} in another Section, or move one out first`
      : `${where}: Section "${section.label}" of ${subject} would hold ${now} controls, more than the ${MAX_CONTROLS_PER_SECTION} a Section holds; put some in another Section`);
  }
  if (after.length > MAX_SECTIONS_PER_SUBJECT && after.length > before.length) {
    throw new CommandError(before.length >= MAX_SECTIONS_PER_SUBJECT
      ? `${where}: ${subject} already has ${before.length} Sections, the most a Subject holds; put ${it} in one of them`
      : `${where}: ${subject} would have ${after.length} Sections, more than the ${MAX_SECTIONS_PER_SUBJECT} a Subject holds; put ${it} in fewer`);
  }
}

/** `full` when at a limit, `over` when past it (a hand-edited file), else null: for `list`. */
export function capacity(count: number, max: number): 'full' | 'over' | null {
  return count > max ? 'over' : count === max ? 'full' : null;
}

/** A button (an `action` control) about to be added, by its key and label. Playback is the play bar's. */
export function checkButton(key: string, label: string, where: string): void {
  if (isPlaybackName(key) || isPlaybackName(label)) throw new CommandError(`${where}: ${PLAYBACK_BUTTON_REFUSAL}`);
}
