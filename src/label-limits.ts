// How wide a label may be, and how wide one is (Ticket #11), and which characters it may use (Ticket #64). One place,
// shared by the two layers:
//
//   - the command line refuses a label over its limit or in characters its kind does not allow before writing it
//     (src/cli/rules.ts, checkLabel), using estimateLabelWidth, since it has no browser;
//   - the page, in development, checks every label it shows, measuring it with the real font, and reports the ones
//     that break a rule (src/store/label-check.ts).
//
// Widths are in CJK characters: one CJK character (or full-width punctuation mark) is 1, whatever the font size,
// because it is drawn 1em wide. The limits are the sidebar as drawn (Issue #34): docs/label-limits.md has the
// measurements, and scripts/test-label-room-browser.mjs fails when the look changes until they are taken again.

/** What a label names: the limit differs by kind (a button's label is shorter than a control's). */
export type LabelKind = 'subject' | 'section' | 'control' | 'button' | 'option' | 'valueName';

/**
 * The widest each kind of label may be, in CJK characters: the room the narrowest place it is drawn leaves, measured
 * in the showcase's workbench (Compact (Slate), labels 12px, panel 283px; docs/label-limits.md, Issue #34).
 */
export const LABEL_LIMITS: Readonly<Record<LabelKind, number>> = {
  // A Subject's label is drawn as a title only on a panel outside the workbench (the workbench shows its initials):
  // its title row is 278px at 15px.
  subject: 18,
  // A Section's title row: 263px, the panel less its chevron.
  section: 22,
  // The narrowest is a colour, whose value is drawn in full before its swatch: "rgba(255,255,255,0.125)", the widest
  // a colour's value gets, takes 142.7px. A select, a text field, an image, a slider and a checkbox all leave more.
  control: 7,
  // An action is a button the width of the panel; its label wraps rather than running out, so one line of it.
  button: 20,
  // An option is the value a select shows beside its label: with a 7-wide label the trigger has room for 12. Its
  // dropdown holds 21.
  option: 12,
  // The name of one value of a paired control (#22), drawn inside its own short track beside the other's, with the
  // value after it, and no label for the pair beside it (#63), so it says on its own what it is ("上边距", not "上").
  // The narrower track is 123.5px, in a row with a lock; beside a four-character value ("-100", 41.8px) it leaves 5.
  valueName: 5,
};

/**
 * The font family labels are measured in: system-ui, as they were drawn before the Slate theme. theme.css now draws
 * Latin letters in Chakra Petch, which is 2–12% narrower than this, so measuring here errs on the safe side; CJK falls
 * back to the system font and counts 1 either way.
 */
const FAMILY = "system-ui, -apple-system, 'SF Pro Display', sans-serif";

/** The font each kind is drawn in (theme.css: labels 400 12px, Section titles 600 12px, a Subject's 600 15px). */
export const LABEL_FONTS: Readonly<Record<LabelKind, { font: string; size: number }>> = {
  subject: { font: `600 15px ${FAMILY}`, size: 15 },
  section: { font: `600 12px ${FAMILY}`, size: 12 },
  control: { font: `400 12px ${FAMILY}`, size: 12 },
  button: { font: `400 12px ${FAMILY}`, size: 12 },
  option: { font: `400 12px ${FAMILY}`, size: 12 },
  valueName: { font: `400 12px ${FAMILY}`, size: 12 },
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

/** English, for a label: printable ASCII, from " " to "~" (letters, digits, spaces, "-", "_", "&" and the like). */
const ENGLISH = /^[\x20-\x7e]*$/;

/** The example given with a refused Subject label when its key gives none. */
const FALLBACK_EXAMPLE = 'Hero title';

/**
 * An English label for the thing named `key`, to give as an example: the key in words (`heroHover` → "Hero hover"),
 * or FALLBACK_EXAMPLE when that is not English or too wide for a Subject label.
 */
function englishExample(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim().toLowerCase();
  const example = words.charAt(0).toUpperCase() + words.slice(1);
  return example && ENGLISH.test(example) && !isOverLimit('subject', estimateLabelWidth(example)) ? example : FALLBACK_EXAMPLE;
}

/**
 * The sentence both layers use, after `<where>: `, for a Subject label that is not English (#64); null when it is, and
 * for every other kind, whose labels default to Chinese and may use any character. Only a Subject's label is English:
 * the initials bar shows its first letter. `key` is the Subject's key, for an English example to write instead.
 */
export function notEnglishMessage(kind: LabelKind, label: string, key: string): string | null {
  if (kind !== 'subject' || ENGLISH.test(label)) return null;
  return `the label ${JSON.stringify(label)} is not English, and ${NAMES[kind]} is English only (letters, digits, spaces and ASCII punctuation); write it in English, for example ${JSON.stringify(englishExample(key))}`;
}
