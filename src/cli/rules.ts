// The checks every command that names or places something runs before it writes anything. One place, so the
// limits still to come plug in here and every command gets them at once:
//
//   - label length by rendered width (Ticket #11): checkLabel
//   - Section and Subject capacity, at most 12 controls per Section and 8 Sections per Subject (Ticket #10): checkPlacement
//   - no playback button: play, pause and replay belong in the play bar (Ticket #24): checkButton
//
// Each check throws a CommandError with one actionable sentence; nothing is written when one fails.
import { CommandError } from './subjects';
import type { SectionData } from '../store/structure';
import { isPlaybackName, PLAYBACK_BUTTON_REFUSAL } from '../playbar/names';

/** What a label names, so a limit can differ by kind (a button's label is shorter than a control's). */
export type LabelKind = 'subject' | 'section' | 'control' | 'button' | 'option';

const NAMES: Record<LabelKind, string> = { subject: 'the Subject label', section: 'the Section label', control: 'the label', button: 'the label', option: 'an option label' };

/** A label as people will see it. `where` prefixes the message (`hero.gap`). */
export function checkLabel(kind: LabelKind, label: string, where: string): string {
  if (!label.trim()) throw new CommandError(`${where}: ${NAMES[kind]} is empty`);
  if (/[\r\n]/.test(label)) throw new CommandError(`${where}: ${NAMES[kind]} is on more than one line`);
  return label;
}

/** A control about to join a Subject, in `section` (a Section label) or in no Section. */
export function checkPlacement(_subject: { key: string; sections: SectionData[] }, _section: string | null, _control: string): void {
  // No capacity limit yet (Ticket #10).
}

/** A button (an `action` control) about to be added, by its key and label. Playback is the play bar's. */
export function checkButton(key: string, label: string, where: string): void {
  if (isPlaybackName(key) || isPlaybackName(label)) throw new CommandError(`${where}: ${PLAYBACK_BUTTON_REFUSAL}`);
}
