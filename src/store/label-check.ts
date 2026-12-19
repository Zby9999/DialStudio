// The second layer of the label rules (Tickets #11, #64): in development, the page measures every label it shows with
// the font it is drawn in and lists the ones over their limit, and the Subject labels not in English
// (src/label-limits.ts). The command line is the first layer; this catches what got past it: a Subject file edited by
// hand, a Subject label or an option label in the code.
import { LABEL_FONTS, isOverLimit, labelKindOf, notEnglishMessage, overLimitMessage, type LabelKind } from '../label-limits';
import type { ControlMeta } from './DialStore';

let context: CanvasRenderingContext2D | null | undefined;

/** How wide `label` is drawn, in CJK characters; null where nothing can measure (no document: SSR, Node). */
function measure(kind: LabelKind, label: string): number | null {
  if (context === undefined) {
    try {
      context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
    } catch {
      context = null;
    }
  }
  if (!context) return null;
  context.font = LABEL_FONTS[kind].font;
  return context.measureText(label).width / LABEL_FONTS[kind].size;
}

/**
 * Each label of a Subject that breaks a rule (in characters its kind does not allow, else over its limit), as
 * `<where>: <why>`, in the order the sidebar draws them: the Subject's own label, then its controls, each Section's
 * label before its controls, a select's options after its label.
 */
export function labelErrors(id: string, name: string, controls: readonly ControlMeta[]): string[] {
  const errors: string[] = [];
  // A control or button has a hint to put the explanation in; the command to write it goes with the error.
  const check = (kind: LabelKind, label: string, where: string, hintable = false) => {
    const width = measure(kind, label);
    if (width === null || !isOverLimit(kind, width)) return;
    const hint = hintable ? `mallestudio hint ${where} ${JSON.stringify(label)}` : undefined;
    errors.push(`${where}: ${overLimitMessage(kind, label, width, hint)}`);
  };
  // The Subject's label, declared in the code with its key and mirrored into its file, is English only.
  const notEnglish = notEnglishMessage('subject', name, id);
  if (notEnglish) errors.push(`Subject ${JSON.stringify(id)}: ${notEnglish}`);
  else check('subject', name, `Subject ${JSON.stringify(id)}`);
  const visit = (list: readonly ControlMeta[]) => {
    for (const control of list) {
      if (control.type === 'folder') {
        check('section', control.label, `${id} section ${JSON.stringify(control.label)}`);
        visit(control.children ?? []);
        continue;
      }
      const where = `${id}.${control.path}`;
      check(labelKindOf(control.type), control.label, where, true);
      // A pair's values each show a name of their own, in a short track.
      for (const member of control.type === 'pair' ? control.children ?? [] : []) {
        check('valueName', member.label, `${id}.${member.path}`);
      }
      for (const option of control.type === 'select' ? control.options ?? [] : []) {
        const [value, label] = typeof option === 'string' ? [option, option] : [option.value, option.label];
        check('option', label, `${where} option ${JSON.stringify(value)}`);
      }
    }
  };
  visit(controls);
  return errors;
}
