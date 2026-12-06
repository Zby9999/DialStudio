// How many controls a Section holds and how many Sections a Subject holds (Ticket #10), calibrated against the
// sidebar as drawn (Issue #34; the measurements and how these follow from them are in docs/label-limits.md).
//
// The rule: picking a Subject and opening one of its Sections (two clicks) shows every control of that Section
// without scrolling (Spec #2, story 26). With the other Sections closed, a full Subject is then
// MAX_SECTIONS_PER_SUBJECT Section rows (34px title + 1px border) plus MAX_CONTROLS_PER_SECTION rows at a 32px pitch
// (26px row + 6px gap), and that has to fit the 667px the panel shows at 1280×720, the smallest common window (a
// 13-inch laptop's Chrome less its tabs and address bar; 720 less the 43px panel header and 10px padding below):
// 8 × 35 + 12 × 32 = 664. One more Section (699) or one more control (696) would not fit. Rows taller than one
// row (a transition's curve editor, a spring) take more than their share; the count does not weigh them.

/** The most controls one Section holds. */
export const MAX_CONTROLS_PER_SECTION = 12;
/** The most Sections one Subject holds. */
export const MAX_SECTIONS_PER_SUBJECT = 8;
