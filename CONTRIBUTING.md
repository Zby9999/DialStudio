# Contributing to Dialstudio

Thanks for contributing.

## Development setup

1. Clone the repo.
2. Install dependencies with `npm i`.
3. Run `npm run typecheck` and `npm test` before opening a PR.

## Tests

`npm test` is the single entry point. It builds the package, builds the browser fixtures into `.toolbar-fixtures`, serves them on a free local port, and runs every `scripts/test-*.mjs` script headlessly in Chrome. It needs Google Chrome installed; Playwright comes with the dev dependencies and uses that Chrome. Set `DIALKIT_SKIP_BUILD=1` to reuse an existing `dist/`.

| Script | Checks |
| --- | --- |
| `test-vanilla-browser.mjs` | Every control, shortcuts, the timeline dock, and cleanup in the plain HTML example |
| `test-subject-files-browser.mjs` | Current values in `dialstudio/`: a Vite dev server with `dialstudio/vite` and the React fixture in `scripts/fixtures/subject-files`; a drag writes the Subject file, writes are coalesced with no hot update, reloads and restarts read it back, two open pages follow each other, edits to it reach the open page, nothing goes to browser storage |
| `test-cli.mjs` | `dialstudio list`, `get` and `set` on a copy of `scripts/fixtures/cli-project` with no dev server: output, filtering, `--json`, finding the project, writing the file, rounding, and refusing out-of-range, wrong-type and unknown values without writing |
| `test-cli-add.mjs` | `dialstudio add` on a copy of `scripts/fixtures/cli-add` with no dev server: the declaration in the source (React, vanilla, a constant, an imported constant), label, hint, Section, value and declaration in the Subject file, every control type, new Subjects beside another or in a vanilla module, and refusals that change neither source nor file (a playback button among them, Ticket #24) |
| `test-cli-add-browser.mjs` | `dialstudio add` against a running page: Vite serving `scripts/fixtures/cli-live` in the workbench (React and vanilla, a control with Section and hint, a new Subject) and `dialstudio serve` on `scripts/fixtures/vanilla-host`; the new control shows in the sidebar without a manual reload |
| `test-cli-organize.mjs` | `dialstudio move`, `label`, `hint`, `section` and `copy` on a copy of `scripts/fixtures/cli-organize` with no dev server: only `structure` changes and never the source, the copy's declaration and file, the capacity limits for `add` and `move`, `list` marking what is full or over, and refusals that change nothing |
| `test-cli-color-tokens.mjs` | Color tokens (Ticket #23) on the command line, on a copy of `scripts/fixtures/cli-project`: `set` to a token by `--name` or `var(--name)` kept as the reference, `list` naming a color's tokens, a color of its own as before; an unknown token (nearest name or list), a page with none and a file without the mirrored tokens refused |
| `test-cli-pair.mjs` | The paired control (Ticket #22) on the command line, on a copy of `scripts/fixtures/cli-add`: `add` with one range or one per value, the names and lock in the Subject file, a pair taking one place in its Section; `set` of each value or both, a locked pair kept equal, conflicting values refused; label limits for the pair and each value's name; `move` refusing a single value |
| `test-cli-organize-browser.mjs` | the same commands against a running page (Vite serving `scripts/fixtures/structure` in the workbench): the sidebar follows with no reload; a Section set to start collapsed starts closed (React and vanilla), also when the page loads right after the command (10 rounds), and changing it while the page is open closes or opens it at once |
| `test-cli-label-limits.mjs` | label limits on the command line, on a copy of `scripts/fixtures/cli-organize`: `label`, `add` (control, button, Section, option), a new Subject, `copy`, `move --section` and `section --rename` refuse a label over its limit with its width, the limit and the hint to write; widths by how labels render (mixed, full-width punctuation, English) |
| `test-label-limits-browser.mjs` | label limits at run time (Vite serving `scripts/fixtures/label-limits`, in the workbench and on a vanilla page): labels over their limits listed above the Subject's controls and in the console in development, following the file live, none in production; no label cut off with an ellipsis; the command line's estimate against the page's measurement |
| `test-cli-browser.mjs` | `dialstudio set` against a running page: a Vite dev server with `dialstudio/vite` serving `scripts/fixtures/cli-live` (React and vanilla) and the workbench; the page follows without a reload or hot update, the control flashes (in the workbench sidebar too), and a control the user is dragging keeps the user's value |
| `test-structure-browser.mjs` | Structure as data (docs/adr/0003): a Vite dev server with `dialstudio/vite` serving `scripts/fixtures/structure`; Sections, labels and hints come from the Subject file and follow edits to it with no reload or hot update and no value changed, values keep their flat path in any Section, one Subject rendered twice shares values, an unlabeled control warns, the workbench sidebar shows the same, React and vanilla; broken declarations (no key, no label, nested group, dotted key, a key declared twice) throw in development |
| `test-workbench-browser.mjs` | The workbench at `/__dialstudio` on a Vite dev server with the React fixture in `scripts/fixtures/workbench`: the sidebar sits beside the stage, the stage is the page's viewport (viewport units, `position: fixed`, a width breakpoint) with the sidebar in and collapsed, a drag in the sidebar reaches the page by its next frame and is kept in `dialstudio/`, the workbench and control shortcuts work with focus in either document, unclaimed keys reach the page, and the sidebar follows a full reload of the stage |
| `test-playbar-browser.mjs` | The play bar (Ticket #24) on a Vite dev server with `scripts/fixtures/playbar`, React and vanilla: in the workbench it sits below the stage and beside the sidebar with the page's viewport shortened to match; play, pause and replay; a click on the track jumps and a drag is drawn by the page at the pointer's time in every next frame, with the time shown by the pointer and a hit area of at least 24px; Space and ←/→ (held: repeating) from the stage and the sidebar, keys on controls left to them; a new duration keeps the time; a replay-only bar with no progress; a floating bar on a page opened directly; playback buttons (by key, label in code, label in the Subject file) failing in development |
| `test-subject-bar-browser.mjs` | The initials bar (Ticket #12) in the workbench on a Vite dev server with the React fixture in `scripts/fixtures/subject-bar`: one button per Subject on the sidebar's left, first character of the label (two when first characters clash), the full label on hover, switching shows only that Subject, the choice survives a reload (`localStorage`), Subjects coming and going while the page runs (falling back to the first when the chosen one leaves), and no bar for a lone Subject |
| `test-color-tokens-browser.mjs` | Color tokens (Ticket #23) on a Vite dev server with `scripts/fixtures/color-tokens`, React in the workbench (tokens read from the stage page) and vanilla in its floating panel: the root's color variables listed with swatch and name (not lengths, not `--dial-*`), a chosen token kept as `var(--name)` and used as is, the control and page following a changed token and a theme attribute on the root, a named color offered as computed, own colors as before, references typed in the row, config tokens, reset and reload, the list mirrored into the Subject file; a page without tokens has the picker only |
| `test-default-marker-browser.mjs` | The default value (Ticket #14) on a Vite dev server with `scripts/fixtures/default-marker`, React in the workbench and vanilla in its floating panel: the dot at a slider's default, a real-pointer drag that holds at the default for `DEFAULT_DETENT_PX` of travel from either side, leaves it without a jump and still reaches both ends, and lands on it exactly when released there; no detent for keys or typed values; a reset button on each control without a track only while it is off its default; a reset is kept in the Subject file |
| `test-undo-browser.mjs` | Undo and redo (Ticket #16) on a Vite dev server with `scripts/fixtures/undo`, in the workbench: a drag undone with one Cmd+Z and kept in the file, Cmd+Shift+Z redoing it; an agent's `dialstudio set` undone with focus in the stage; a locked pair drag, the reset button and each color token choice as one step; one stack across Subjects; redo dropped after a new change; Cmd+Z in a text field left to the field, typing in one field as one step |
| `test-pair-browser.mjs` | The paired control (Ticket #22, layout #63) on a Vite dev server with `scripts/fixtures/pair`, React in the workbench and vanilla in its floating panel: two values in one row read by their own keys, no label for the pair, the lock alone at the row's right end, no room left for a lock a pair does not declare, each with the default dot and detent and no reset button; a position with its own negative ranges; the lock only where declared, locked drags keeping both equal, the lock kept in the file across a reload, a hand-edited locked pair shown equal; a value name over its limit reported |
| `test-next-host-browser.mjs` | Next.js: `next dev` (Turbopack) on a scratch copy of `scripts/fixtures/next-host` with `withDialKit`; through the dev proxy the page keeps its Subject file, the workbench drives it, a drag is kept, `dialstudio set` reaches the running page without a reload, values survive a reload, the file's text matches the other hosts (`scripts/lib/host-checks.mjs`), and Next's hot updates pass through. Installs the fixture's pinned `next`, `react` and `motion` into `.test-projects/next-host` the first time (needs the network) |
| `test-vanilla-host-browser.mjs` | A site without a bundler: `dialstudio serve` on a copy of `scripts/fixtures/vanilla-host` (plain scripts and the vendored browser build); the same checks as for Next.js, plus what the server refuses (a foreign Host, a cross-origin or non-JSON write, dot-files, paths outside the folder) |
| `test-toolbar-browser.mjs` | Version creation, deletion, and numbering in the timeline's Versions menu |
| `test-checkbox-browser.mjs` | Boolean controls as checkboxes in the React and vanilla fixtures: click, label click, Tab focus, space bar, and the value reaching the store |
| `test-timeline-zoom-browser.mjs` | Cmd/Ctrl-scroll zoom on the timeline dock: zooms around the pointer, blocks page scrolling, keeps Shift-scroll panning |

To run one script by hand, build first, run `node scripts/build-toolbar-fixtures.mjs`, serve `.toolbar-fixtures` (for example `python3 -m http.server 3011 --directory .toolbar-fixtures`), and run the script. `DIALKIT_FIXTURE_URL` overrides the fixture URL, and `DIALKIT_PLAYWRIGHT` can point to another Playwright installation. Append `?theme=dark` to a fixture to inspect dark mode.

## Manual checks

For sticky headers, run `node scripts/build-control-fixtures.mjs` and open `/control-fixtures/react.html?multiple&scroll` in the example app (or `vanilla`). Open the panel, then scroll through both sections: the root header stays visible, each section's title and toolbar pin below it, and the next section pushes the previous one away. Append `&inline` to check an embedded panel in the page's scroll area.

Collapse the second section, scroll the first to its top, then collapse it. The version/copy toolbar should fold with the properties, and the visible panel should start shrinking on the same frame, even when its contents exceed the viewport. The bottom edge stays fixed by default; append `&position=top-right` to check that the top edge stays fixed instead. Controls remain opaque and the title rows remain visible, with no empty intermediate panel.

Also collapse both sections while scrolled down, reverse a collapse before it finishes, and toggle the other section during a collapse. Each transition should continue from its current size and settle without a delayed scroll reset.

## Project notes

- `src/styles/theme.css` is copied to `dist/styles.css` during build via `tsup` `onSuccess`.
- `example/photostack` imports `dialstudio/styles.css`, which resolves to `dist/styles.css`.
- `ButtonGroup` actions should remain vertically stacked.

## Pull request guidelines

- Keep PRs single-responsibility and small.
- Include a short summary of what changed and why.
- Add validation notes (for example: `npm run typecheck`, `npm test`).
- Update `README.md` when behavior or API docs change.
