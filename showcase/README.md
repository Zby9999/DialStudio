# Showcase

Every kind of Dialstudio control on one page, rendered by the real components, for tuning the look in the workbench. It runs on this repository's own build (`../dist`), not the npm package; React, Motion and Vite come from the root `node_modules`, so there is nothing to install here.

```sh
npm run showcase          # at the repository root: build, then serve on port 5180
```

Open <http://localhost:5180/__dialstudio> (the workbench). When changing styles in `src/`, run `npm run dev` (a watching tsup build) in another terminal and reload the workbench.

## Subjects: one per thing on the stage

The showcase is also the example agents and people learn grouping from, so it follows `GLOSSARY.md`: a Subject is one thing on the stage, tuned on its own, and each of its Sections is one direction of tuning that thing. Every control acts on its own Subject's thing and nothing else (`data-thing` marks each thing in `src/main.tsx`; `scripts/test-showcase-browser.mjs` checks it). Subject labels are English; controls, Sections and options are Chinese (see `GLOSSARY.md`).

| Subject (key) | The thing | Sections |
| --- | --- | --- |
| Card (`card`) | The figure in the middle of the stage | 尺寸形状 (size, radius, shape), 摆放 (a position pair, rotation), 外观 (a lone button that flips the card, opacity, visibility, outline, outline colour, surface, cover), 阴影 (starts collapsed), 动效 (how it moves, resizes and fades) |
| Caption (`caption`) | The text under the card | 文字 (title, note), 字体 (colour, size, weight, uppercase) |
| Grid (`grid`) | The tiles under the card | 布局 (columns, rows, tile size, column and row gap), 内边距 (left and right, top and bottom), 方块 (colour, radius, how much the tiles' opacity steps), 按钮组 (shuffle, invert, random, restore) |
| Backdrop (`backdrop`) | The dot pattern behind the stage | 网点 (dot size, spacing). Archived |
| Appearance (`appearance`) | The workbench itself (#50) | Eight Sections of `theme.css` design variables; see below |

The timeline dock at the bottom of the stage (`Intro`) animates the card and the caption in.

## Feature → where to find it

| Feature | Subject / Section |
| --- | --- |
| Slider (with its default dot and the hold at the default, #14) | Card / 尺寸形状 (大小, 圆角), Card / 摆放 (旋转), Card / 外观 (不透明度), Caption / 字体 (字号), Grid / 布局, Grid / 方块 (圆角, 深浅差), Backdrop / 网点 |
| Checkbox | Card / 外观 (显示, 描边), Caption / 字体 (大写) |
| Text, and text with a placeholder | Caption / 文字 (标题; 备注 with a placeholder) |
| Colour, in hex and in oklch | Card / 外观 (描边色 hex, 底色 oklch), Card / 阴影 (颜色), Caption / 字体 (颜色), Grid / 方块 (颜色) |
| Colour tokens (#23) | Every colour control on the main page lists the page's `--sc-*` tokens; the four token states are on `tokens.html`, Subject Swatches (below) |
| Select | Card / 尺寸形状 (形状), Caption / 字体 (字重) |
| Image | Card / 外观 (封面) |
| Paired control, unlocked (#22, layout #63) | Grid / 内边距 (左右) |
| Paired control, locked (drag either value and both move) | Grid / 内边距 (上下) |
| Paired control without a lock | Grid / 布局 (间距) |
| Position: a pair whose values have their own ranges, negative allowed (#56) | Card / 摆放 (位置) |
| Transition: spring, time form (`visualDuration`, `bounce`) | Card / 动效 (移动) |
| Transition: spring, physics form (`stiffness`, `damping`, `mass`) | Card / 动效 (落定) |
| Transition: easing curve | Card / 动效 (淡入) |
| A lone button | Card / 外观 (翻面) |
| Consecutive buttons stacking into a button group | Grid / 按钮组 |
| `ButtonGroup` as a standalone component | On the stage, right column (Replay and Pause drive the timeline) |
| Reset button on a control off its default (#14) | The stage's **Off defaults** puts Card, Caption and Grid off their defaults at once; **Back to defaults** returns them |
| Hint on hover | Card / 尺寸形状 (大小), Card / 摆放 (位置), Card / 外观 (底色, 翻面), Card / 动效, Caption / 文字 (备注), Grid / 布局 (间距), Grid / 内边距, Grid / 方块 (深浅差), Grid / 按钮组 (复原), Backdrop / 网点 (大小) |
| A Section that starts collapsed | Card / 阴影 |
| Two Subjects with the same initial (#12) | Card and Caption: the initials bar shows "Car" and "Cap" |
| An archived Subject (#13) | Backdrop: `structure.archived` is `true` in its file, so it is in neither the initials bar nor the sidebar, yet its values still draw the dots. The sidebar has no archive or restore button (#77): `mallestudio restore backdrop` brings it back, `mallestudio archive <subject>` archives one |
| The workbench's own look (#50) | Appearance |
| A page with one Subject (no initials bar) | `lone.html`, Subject Single |
| Play bar as a clock (#24) | `playbar.html`, Subject Orbit |
| Replay only (#24, #58) | `replay.html`, Subject Drop |
| Colour tokens: offered, chosen, none, a page without tokens (#23) | `tokens.html`, Subject Swatches; `tokens-bare.html`, Subject No tokens |
| Fixed stage aspect (#18) | `poster.html`, Subject Poster |
| Timeline dock | The main page, `Intro` |

Sections, labels, hints and "starts collapsed" are data, written to `dialstudio/works/default/<key>.json` with the `mallestudio` command (`move`, `label`, `hint`, `section`, `add … action`, `archive`), never by hand (ADR 0003). Current values are kept there too and committed to git, as in a product (ADR 0002).

## The workbench and the other pages

The initials bar beside the sidebar has a button per Subject; clicking one switches the Subject the sidebar shows, hovering shows the full label, and the choice survives a reload (kept in the host page's `localStorage`, key `mallestudio.workbench.subject`). The top bar's "One Subject only" opens `lone.html`, which has a single Subject, so the initials bar is not shown; going back brings the bar back as the page changes.

"Play bar: scrub" opens `playbar.html`: the page renders at the time the play bar gives it (`usePlaybar`), and the bar at the bottom of the stage plays, pauses, replays, scrubs and jumps on click; Space and the arrow keys work too. "Play bar: replay only" opens `replay.html`: the page is a CSS animation that gives only a replay callback (`usePlaybarReplay`), so there is no play bar, only a replay button in the title bar.

"Color tokens" opens `tokens.html` (#23): the page's root has a few colour variables (`--brand`, `--accent`, `--ink`; `--space` is a length and is not listed). Subject Swatches (`tokens`) colours three swatches, one per state: `pick` offers the page's tokens in its popover and holds a colour of its own, where a token or a new colour can be picked; `chosen` holds `--brand`, as the reference `var(--brand)`; `none` declares `tokens: []`, so it has the picker only. "A page without tokens" opens `tokens-bare.html`, whose root has no colour variables, so its colour control falls back to the picker only. "Switch brand color" changes `--brand` on the page: the `chosen` swatch follows, and its value stays the reference.

"Poster (3:4)" opens `poster.html` (#18): the page declares a fixed aspect with `useStageAspect('3:4')`, so in the workbench the stage is 3:4, centred in the space left, on the surround colour (`--dialstudio-surround`); resizing the window, collapsing the sidebar or dragging Appearance's sidebar width keeps the aspect. The poster is laid out in `vw`, so it scales with the stage. Subject Poster (`poster`) tunes its background, ink, title size and margin. Opened directly, the page fills the window.

The top bar switches between light, dark and the system theme. The workbench's host page only follows the system for now, so inside the stage the showcase sets `data-theme` on the host's sidebar and on the host's `<html>` itself (the host's own colours, `.dialstudio-host` in `theme.css`; same origin, see ADR 0004). This is the showcase's doing only; nothing in `src/` depends on it.

## Appearance: Dialstudio tuning itself

The main page's Appearance Subject turns the design variables of `src/styles/theme.css` into controls: the 11 Slate greys (`--dial-slate-*`), fonts, sizes and weights, row heights and paddings, radii, shadows and overlays (one set each for dark and light), plus the workbench host page's `--dialstudio-*` (sidebar width, borders and text, stage and surround colours). Colour roles (surface, text, border…) are not controls: in `theme.css` each role takes a fixed grey in dark and in light, so dragging one grey moves every role that uses it. The font is a select (Chakra Petch or the system font) and tabular numbers a checkbox, as in the visual line's theme Subject.

The `--dial-*` variables left out: the colour roles (above); `--dial-section-header-height` (computed from the row height); the colour control's own `--dial-color-*`; the timeline dock's `--dial-timeline-*` widths and header height (the timeline's own layout, with a separate set for narrow screens, and no Section has room). The code is in `showcase/src/appearance.ts` (the variable table, and reading and writing `theme.css`), `showcase/src/use-appearance.ts` (applying it in the page) and `showcase/save-appearance.ts` (the save command).

- **The defaults are `theme.css`**: on start the page reads each variable from `theme.css` as its default, so the default look is exactly the look without this Subject.
- **How it applies**: the current values make a stylesheet laid over `theme.css`, in both the page on the stage and the host page, so a drag shows at once, with no reload. The play bar, replay-only and one-Subject pages do not show this Subject but read its kept values, so the look is the same there.
- **Kept**: the current values, Sections and Chinese labels are in `dialstudio/works/default/appearance.json`, committed to git.
- **Save (a checkpoint)**: once the look is right, save the current values as the new defaults, that is, into `theme.css`:

  ```sh
  npm run appearance:save
  ```

  It writes the current values of `appearance.json` to the matching variables of `src/styles/theme.css` (light values both under `data-theme="light"` and under the system theme), and changes nothing else. From then on `theme.css` itself is this look, and opening the showcase again changes nothing (the defaults move to these values too). This changes the workbench's look in every project: open it as its own PR and wait for a yes. `-- --values <file> --theme <file>` points it at other files.
- **Editing `theme.css` directly**: a control never moved has its current value equal to the old default, and follows the new default next time, so a direct edit of `theme.css` shows; a moved control keeps its value over `theme.css`, so reset it in the sidebar to see what `theme.css` says.

To compare the look before and after a change: `node scripts/screenshot-showcase.mjs <dir> [--root <another checkout>] [--hide-subject appearance]` takes the screenshots, `node scripts/screenshot-showcase.mjs --compare <dir-a> <dir-b>` compares them pixel by pixel (two runs of the same code differ by a few shades on scattered pixels, which is antialiasing jitter: at most 64 pixels, each channel off by at most 8, are reported but not counted as different).
