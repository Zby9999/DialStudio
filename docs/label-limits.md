# Label limits and capacity, as measured

The label limits (`LABEL_LIMITS` in `src/label-limits.ts`) and the capacity (`MAX_CONTROLS_PER_SECTION` and `MAX_SECTIONS_PER_SUBJECT` in `src/capacity.ts`) are the sidebar as drawn (Issue #34). This page has the measurements and how each number follows from them. The command line, the check in the page during development and `mallestudio migrate` all read these constants.

## How it is measured

`node scripts/measure-sidebar.mjs` (after `npm run build`) serves a scratch copy of the showcase, with its Subjects' values as last committed, and opens the workbench in headless Chrome. In every Subject it sets each label to 1, 2, 3… copies of "字" until the label runs into its value or out of its row, and prints the narrowest room of each kind. `scripts/test-label-room-browser.mjs` takes the same measurements and fails when a limit no longer equals the room, so a change to the look calls for this again.

Widths are in CJK characters: one CJK character is drawn 1em wide, so it counts 1 at any font size (see `estimateLabelWidth`).

Taken on 2026-12-19 in the Compact (Slate) look, dark only, with the theme defaults of PR #97 and the 300px sidebar of PR #102: labels 400 12px, Section titles 600 12px, a lone panel's title 600 15px.

## Window sizes

The sizes are browser viewports, not screens. Each is a common window less Chrome's tabs and address bar:

| Viewport | Window |
| --- | --- |
| 1280×720 | 13-inch laptop, 1280×800 |
| 1440×810 | 15-inch laptop, 1440×900 |
| 1920×990 | full-HD desktop, 1920×1080 |

The sidebar has a fixed width, so every width below is the same at all three sizes. Only the height the panel shows changes.

## Geometry

| What | Measured |
| --- | --- |
| Sidebar | 340px wide (the initials rail and the panel) |
| Panel | 283px wide |
| Row | 26px high, 32px apart (6px gap) |
| Section | 35px for its title row and border, closed; 35 + 32 × controls, open |
| Panel header | 43px |
| Padding below the last Section | 10px |
| Panel shown, below its header | 677px at 1280×720, 767px at 1440×810, 947px at 1920×990 |

## Label room

The room is the most CJK characters a label can have in the narrowest place that kind of label is drawn.

| Where | Room | Measured against |
| --- | --- | --- |
| Colour | 7 | its value drawn in full before the swatch, at its widest: `rgba(255,255,255,0.125)`, 142.7px |
| Select | 15 / 7 / 6 | an option of 4 / 12 / 13 characters as its value, beside the chevron |
| Image | 14 | the file name ("Dunes") shown in full |
| Text | 16 | the field keeps 63px, as much as a colour's hex value takes |
| Slider | 18 | a four-character value, `-100`, 41.8px |
| Checkbox | 20 | the row |
| Value of a pair | 5 | the narrower track (123.5px, beside a lock) and a four-character value |
| Button | 20 | one line of a button the width of the panel |
| Section | 22 | its title row, 263px |
| Option, in the dropdown | 21 | the dropdown, 283px |
| Subject, on a lone panel | 18 | its title row, 278px at 15px |

The workbench does not draw a Subject's label: its initials bar shows the initials, with the label as a tooltip. The label is drawn as a title only on a panel outside the workbench, so that title row is where it is measured.

## The limits

| Kind | Before | Now | Follows from |
| --- | --- | --- | --- |
| Control | 6 | 7 | the narrowest control: a colour |
| Option | 6 | 12 | the widest option that still leaves a select room for a control label (7 with an option of 12, 6 with 13) and fits the dropdown (21) |
| Value of a pair | 3 | 5 | the narrower track of a pair |
| Button | 4 | 20 | one line of an action's button |
| Section | 6 | 22 | a Section's title row |
| Subject | 6 | 18 | a lone panel's title row |

A limit says what fits, not what reads well. A label stays short and natural, and an explanation goes in the hint.

The estimate the command line uses has no browser, so it measures Latin letters in system-ui (SF Pro), which is 2–12% wider than the Chakra Petch the sidebar draws them in. It errs on the safe side: an English label it lets through always fits.

## Capacity

The rule (Spec #2, story 26): picking a Subject and opening one of its Sections, two clicks, shows every control of that Section without scrolling. With the other Sections closed, a full Subject takes

    MAX_SECTIONS_PER_SUBJECT × 35 + MAX_CONTROLS_PER_SECTION × 32

and has to fit the 667px the panel shows at 1280×720, the smallest size (677px less the 10px below the last Section).

| Sections × controls | Height | Fits 667px |
| --- | --- | --- |
| 8 × 12 | 280 + 384 = 664 | yes |
| 9 × 12 | 315 + 384 = 699 | no |
| 8 × 13 | 280 + 416 = 696 | no |

So the capacity stays 12 controls a Section and 8 Sections a Subject, now measured rather than provisional. Neither can grow by one without the other giving way. At 1440×810 and 1920×990 there is 93px and 273px to spare.

The count assumes plain rows. A control drawn taller than one row (a transition's curve editor is about 300px, a spring's about as much) takes more than its share, and the count does not weigh it.

## Not covered

- **The timeline's label column** (86px) shows each clip's key in words, not a label anyone writes, so it sets no limit.
- **A text field's value** has no width of its own: it fills what its label leaves. The 63px it keeps beside a 7-wide label is what was measured, not something the CSS enforces.
- **Controls in no Section** sit above the Sections and are not counted by the capacity. A Subject with 8 full Sections and loose controls scrolls.
- **The margin at 1280×720 is 3px.** A viewport lower than 720 (a Dock that is always shown, a bookmarks bar) scrolls a full Subject by a row or so.
- **The option limit gives way to the control limit.** The dropdown holds 21, but a select draws its option beside its label, and 12 is the widest that still leaves room for a 7-wide label.
