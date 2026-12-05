// The second layer of the label limits (Ticket #11): in development, the page measures every label it shows with
// the font it is drawn in and lists the ones over their limit (src/label-limits.ts). The command line is the first
// layer; this catches what got past it: a Subject file edited by hand, a Subject label or an option label in the code.
import { LABEL_FONTS, LABEL_FONT_SIZES, isOverLimit, overLimitMessage, type LabelKind } from '../label-limits';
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
  context.font = LABEL_FONTS[kind];
  return context.measureText(label).width / LABEL_FONT_SIZES[kind];
}

/**
 * Each label of a Subject over its limit, as `<where>: <why>`, in the order the sidebar draws them: the Subject's
 * own label, then its controls, each Section's label before its controls, a select's options after its label.
 */
export function labelErrors(id: string, name: string, controls: readonly ControlMeta[], sectionPrefix: string): string[] {
  const errors: string[] = [];
  const check = (kind: LabelKind, label: string, where: string) => {
    const width = measure(kind, label);
    if (width !== null && isOverLimit(kind, width)) errors.push(`${where}: ${overLimitMessage(kind, label, width)}`);
  };
  check('subject', name, `Subject "${id}"`);
  const visit = (list: readonly ControlMeta[]) => {
    for (const control of list) {
      if (control.type === 'folder') {
        const label = control.path.startsWith(sectionPrefix) ? control.path.slice(sectionPrefix.length) : control.label;
        check('section', control.label, `${id} section ${JSON.stringify(label)}`);
        visit(control.children ?? []);
        continue;
      }
      const where = `${id}.${control.path}`;
      check(control.type === 'action' ? 'button' : 'control', control.label, where);
      for (const option of control.type === 'select' ? control.options ?? [] : []) {
        const [value, label] = typeof option === 'string' ? [option, option] : [option.value, option.label];
        check('option', label, `${where} option ${JSON.stringify(value)}`);
      }
    }
  };
  visit(controls);
  return errors;
}
