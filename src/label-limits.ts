// How wide a label may be, and how wide one is (Ticket #11). One place, shared by the two layers:
//
//   - the command line refuses a label over its limit before writing it (src/cli/rules.ts, checkLabel), using
//     estimateLabelWidth, since it has no browser;
//   - the page, in development, measures every label it shows with the real font and reports the ones over their
//     limit (src/store/label-check.ts).
//
// Widths are in CJK characters: one CJK character (or full-width punctuation mark) is 1, whatever the font size,
// because it is drawn 1em wide. The limits are to be calibrated against the sidebar as drawn (Issue #34).

/** What a label names: the limit differs by kind (a button's label is shorter than a control's). */
export type LabelKind = 'subject' | 'section' | 'control' | 'button' | 'option' | 'valueName';

/**
 * The widest each kind of label may be, in CJK characters. Sized on the narrowest place each is drawn (#34, current
 * style, 13px labels: a slider leaves about 209px, a checkbox 217px, a select about 159px beside a short value, a
 * Section header 234px; the new style's narrowest is a colour control at about 141px). Six CJK characters at 13px
 * are 78px and fit all of these with room to spare; a button's label sits beside its icon in a shorter pill.
 */
export const LABEL_LIMITS: Readonly<Record<LabelKind, number>> = {
  subject: 6,
  section: 6,
  control: 6,
  button: 4,
  option: 6,
  // The name of one value of a paired control (#22), drawn inside its own short track beside the other's, with the
  // value after it, and no label for the pair beside it (#63), so it says on its own what it is ("上边距", not "上").
  // Measured in the showcase workbench (Compact (Slate), 13px): a value's track is 89.5px in a row with a lock (24px
  // button) and 104.5px without; less 8px padding each side and the 4px gap, the narrower leaves 69.5px, and a
  // four-character value such as "-100" (26.6px in Chakra Petch) leaves 42.9px, 3.3 CJK characters. So three.
  valueName: 3,
};

/**
 * The font family labels are measured in: system-ui, as they were drawn before the Slate theme. theme.css now draws
 * Latin letters in Chakra Petch (400, titles 500), which at 13px is 2–12% narrower than this, so measuring here errs
 * on the safe side; CJK falls back to system-ui and counts 1 either way. Recalibrating belongs with Issue #34.
 */
const FAMILY = "system-ui, -apple-system, 'SF Pro Display', sans-serif";

/** The font each kind is drawn in (theme.css) and its size in px, for measuring it in the page. */
export const LABEL_FONTS: Readonly<Record<LabelKind, { font: string; size: number }>> = {
  subject: { font: `600 15px ${FAMILY}`, size: 15 },
  section: { font: `600 13px ${FAMILY}`, size: 13 },
  control: { font: `500 13px ${FAMILY}`, size: 13 },
  button: { font: `500 13px ${FAMILY}`, size: 13 },
  option: { font: `500 13px ${FAMILY}`, size: 13 },
  valueName: { font: `500 13px ${FAMILY}`, size: 13 },
};

/** The kind of a control's own label: an action's is a button's. */
export function labelKindOf(type: string): 'control' | 'button' {
  return type === 'action' ? 'button' : 'control';
}

// Widths in em of system-ui (SF Pro Text, PingFang SC) at 13px, weight 500, measured with canvas in Chrome on macOS.
// Below 20px SF Pro is drawn in its wider Text optical size, so these are not the Display widths. Weight 600 (Section
// and Subject labels) is about 2% wider in Latin letters; CJK is 1 at every weight. How far this lands from the
// measurement is in the PR of #11 and checked by scripts/test-label-limits-browser.mjs.

/** Printable ASCII, from " " (32) to "~" (126), one width each. */
const ASCII = [0.27, 0.32, 0.5, 0.64, 0.64, 0.96, 0.72, 0.31, 0.39, 0.39, 0.47, 0.64, 0.31, 0.47, 0.31, 0.31, 0.64, 0.47, 0.61, 0.64, 0.65, 0.63, 0.65, 0.59, 0.65, 0.65, 0.31, 0.31, 0.64, 0.64, 0.64, 0.52, 0.92, 0.69, 0.66, 0.72, 0.73, 0.6, 0.57, 0.74, 0.75, 0.28, 0.55, 0.67, 0.57, 0.88, 0.74, 0.77, 0.64, 0.77, 0.66, 0.64, 0.64, 0.74, 0.68, 0.98, 0.69, 0.67, 0.66, 0.39, 0.31, 0.39, 0.64, 0.56, 0.49, 0.56, 0.62, 0.56, 0.62, 0.57, 0.37, 0.62, 0.6, 0.25, 0.25, 0.56, 0.26, 0.89, 0.59, 0.59, 0.62, 0.62, 0.4, 0.52, 0.38, 0.59, 0.55, 0.79, 0.54, 0.56, 0.54, 0.39, 0.27, 0.39, 0.64];
const SPECIAL: Record<string, number> = { '“': 0.48, '”': 0.48, '‘': 0.31, '’': 0.31, '·': 0.31, '•': 0.47, '…': 0.85, '—': 0.88, '–': 0.59, '°': 0.47, '×': 0.64 };

function charWidth(ch: string): number {
  const code = ch.codePointAt(0)!;
  if (code >= 32 && code < 127) return ASCII[code - 32];
  if (ch in SPECIAL) return SPECIAL[ch];
  // Accented Latin, Greek and Cyrillic letters are about as wide as plain lowercase ones.
  if (/[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u.test(ch)) return 0.6;
  // CJK, kana, hangul, full-width punctuation and forms, emoji, anything else: a full square, the safe side.
  return 1;
}

/** Full-width punctuation: drawn 1 wide, but the second of two in a row takes half (Chrome trims the space between). */
const FULL_WIDTH_PUNCTUATION = /[\u3001-\u3003\u3008-\u3011\u3014-\u301F\uFF01-\uFF0F\uFF1A-\uFF20\uFF3B-\uFF40\uFF5B-\uFF65]/u;

/** How wide `label` renders, in CJK characters, estimated from its characters without a browser. */
export function estimateLabelWidth(label: string): number {
  let width = 0;
  let afterPunctuation = false;
  for (const ch of label) {
    const punctuation = FULL_WIDTH_PUNCTUATION.test(ch);
    width += punctuation && afterPunctuation ? 0.5 : charWidth(ch);
    afterPunctuation = punctuation;
  }
  return width;
}

/** A width for a message: one decimal, none when whole (`19`, `6.5`). */
export function formatLabelWidth(width: number): string {
  return String(Math.round(width * 10) / 10);
}

const NAMES: Record<LabelKind, string> = { subject: 'a Subject label', section: 'a Section label', control: 'a control label', button: 'a button label', option: 'an option label', valueName: 'the name of one value of a pair' };

/**
 * The sentence both layers use for a label over its limit, after `<where>: `. `hint` is how to put the explanation
 * in the hint instead (a flag or a command), for things that have one.
 */
export function overLimitMessage(kind: LabelKind, label: string, width: number, hint?: string): string {
  const advice = hint ? `shorten it and put the explanation in the hint: ${hint}` : 'shorten it';
  return `the label ${JSON.stringify(label)} is ${formatLabelWidth(width)} wide, over the ${LABEL_LIMITS[kind]} ${NAMES[kind]} may be (a CJK character counts 1); ${advice}`;
}

/** Whether `width` is over the limit of `kind`; a hair of rounding does not count. */
export function isOverLimit(kind: LabelKind, width: number): boolean {
  return width > LABEL_LIMITS[kind] + 0.01;
}
