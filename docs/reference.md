# Reference

[Quick start](../README.md#quick-start) · [Timeline guide](timeline.md)

Import APIs and types from the entry for your adapter: `mallestudio` (React) or `mallestudio/vanilla`.

## Controls

A Subject's controls are a flat object of control keys to definitions (`SubjectConfig`). A value's path is the Subject key and the control key, `card.radius`. Code declares only keys, types, ranges and defaults: Sections, labels and hints are data in the Subject's file ([Sections, labels and hints](#sections-labels-and-hints), docs/adr/0003). In development, `useDialKit` and `createDialKit` throw a `SubjectDeclarationError` where they are called when the Subject has no label or no key, when a control is a nested group, when a control key contains `.`, or when a control is the removed XY pad (`type: "pad"`; the error gives the [pair](#positions) to use instead). A control with no label shows its key, converted from camelCase to words, and warns in development.

### Seeds

Declare at most one Seed per Subject. Its value is an integer from −2147483648 through 2147483647 and its default is zero when omitted. Invalid defaults and duplicate Seeds fail in development. An invalid controller update leaves the Seed unchanged. The page uses the number to drive its own rendering.

```ts
const ink = useDialKitController("Ink", {
  pattern: {
    type: "seed", default: 7,
    rules: {
      size: { min: 20, max: 44, step: 2 },
      left: { oneOf: [8, 16] },
      tint: { oneOf: ["var(--brand)", "#224466"] },
    },
    derive: seed => ({ right: 8 + (seed & 7) }),
  },
  size: [62, 0, 100, 1],
  padding: { type: "pair", of: { left: 8, right: 8 }, range: [0, 32, 1], lock: "unlocked" },
  tint: { type: "color", default: "#224466", tokens: ["--brand"] },
}, { id: "ink" });

// In a page event handler
ink.setValues({ pattern: 8, size: 52 });
```

Use the hook inside a React component. Vanilla's `createDialKit` accepts the same arguments. Define `:root { --brand: #167644 }` on the page and use `ink.values.tint` directly in CSS. The Pair exposes `ink.values.left` and `ink.values.right`. Labels and hints live in the Subject file.

#### Seed defaults

A rule targets one flat value key in its own Subject. Each key draws independently, so reordering controls leaves the results unchanged. Use `true` for the full slider grid, a toggle, a select or an image with options. Limit a slider with `min`, `max` and `step`, or specify candidates with `oneOf`. Use `exclude` to remove choices. Text, colors and Transitions require explicit candidates. Token references must be allowed by the color declaration. Actions, upload-only images, Seeds and lock keys cannot be targets.

A pure, synchronous `derive(seed)` returns a flat patch. A valid entry overrides a rule, even an exclusion. Illegal entries are ignored. A thrown error or Promise leaves the rules in effect. For a Pair declared locked, target only one member with a rule. A callback can return either member or both with equal values. Locking an unlocked Pair shares the first member's target until unlocked.

The example generates size 38 at Seed 7 and 32 at Seed 8. The event handler then tunes 32 to 52. The dot and 12 CSS px Detent stay at 32. Other controls keep their declared defaults unless generated. A Reset button appears only off the effective default. It restores that value in one undo step, preserving references such as `var(--brand)`. Transition field markers appear only in the default mode. Reset restores the complete Transition, including its mode. Resetting a Subject with rules or a callback keeps its Seed.

```sh
mallestudio set ink.pattern 8 ink.size 52 --json
mallestudio get ink.size --json
mallestudio get ink --json
```

Only on request, run `mallestudio save ink` after the page finishes generation. The CLI uses mirrored rules without executing project code. A changed selection with a callback can report `derivePending: true`. Its provisional `seedState.pending.explicitKeys` preserves explicit edits, even when they equal a provisional result. Open the development page to run the callback and clear pending. Inspect `default`, `effectiveDefault` and `value` with `get ink.size --json`. Save can write Seed 8 and size 52 while the generated target stays 32. A generated value alone is ineligible.

#### Variants

Use Variants to explore styles in one Work, then tune a chosen starting point. Compare independent Works in Multiview or use a Select for a few named options. The strip appears below the stage when a visible Subject declares a Seed. If multiple Subjects have Seeds, choose the Subject in the sidebar to browse its Seed. Tuning a Subject without a Seed leaves the current strip available.

- Scroll, drag or swipe to select the Cover at the left edge. One continuous gesture is one undo step. Click a Cover to select it directly. With the strip focused, use the left and right arrow keys to step through Seeds. Stepping past either integer limit wraps to the other end.
- Type a signed integer and press Enter or leave the field to apply it. Escape cancels the edit. Invalid input returns to the current Seed. **Randomize** selects a different Seed.
- Hover over another Cover to preview its rendering on the stage. The preview uses the same size and alignment as the live stage and follows its play bar, including while paused. Moving away reveals the live stage again. Previewing leaves the selection, Subject files and undo history alone. Covers use the Work's current viewport and each choice's own tuning.
- Click the chevron to fold the Covers and keep the field and **Randomize** available. Collapsing the sidebar hides both Variants and the play bar above it. At widths of 620px or less the sidebar moves below the stage and scrolls separately.

In a separate Work named `print` with an Ink Subject without a Seed and a Paper gap slider, declare a Seed and change two Subjects together.

```sh
mallestudio add ink.pattern seed 7 --label 图案 --hint 选择图案 --work print
mallestudio set ink.pattern 8 paper.gap 24 --work print
```

All the Work's Seed values together identify a selection. Changing one keeps the other Seeds and switches the tuning of every Subject, including those with a saved file that have yet to mount on this visit. A new selection starts at each Subject's effective defaults. Returning to a selection through the page restores its edits from this tab's memory. Explicit values in the same call override that starting point. Setting the same Seed again keeps the current tuning.

The Subject files contain only the current selection and its tuning. Reopening a Work from Multiview first reads those files, including any changes made while the stage was closed. The tab keeps its earlier choices available until the workbench reloads or closes. Other tabs follow the current selection and keep their own inactive drafts. The CLI has no access to drafts, even with a browser open. When a command changes a Seed, it starts from defaults across the Work and applies explicit overrides in any argument order. A legacy file can supply defaults without a declaration. A missing default for a saved parameter blocks the switch until the page registers that Subject again. The plain-site proxy accepts up to 64 MiB per grouped request, including the current and proposed file contents.

A selection, including a change of Seed through a reset or preset, forms one undo step across Subjects. Reset and preset operations supply the chosen Subject's complete values. Both tabs see drag updates as they reach disk, and one undo takes back a whole drag in either tab. A write for an outgoing selection cannot carry its pending tuning into another one.

#### Variants commands

Use the [lettering example](../README.md#variants) in a fresh default Work for this session. It has size, gap and weight controls and no callback. Run from the project folder. For a named Work, replace `--work default` with `--work <id>` and append that selector once to each remaining data command, including Save.

```sh
mallestudio variants --help
mallestudio list ink --work default
mallestudio variants ink
mallestudio variants ink --sample 7,8,9 --json
```

- `list` appends a Variants summary to each affected control, such as `Variants 20..44 step 2`. Inspect `subjects[].variants` in `mallestudio list --json` for the Seed key, rule origin, source and effective maps and `hasDerive`.
- `variants` reads the effective rules. With `--json`, `source` is `source` or `override`. Compare `sourceRules` and `effectiveRules`. The top-level `derivePending` describes the current choice.
- `--sample` takes comma-separated Seeds. Each sample contains `seed` and `generated` before tuning or callbacks. A sample with a callback has its own `derivePending: true`. Sampling changes neither the selection nor the file.

**Narrow the range.** Use flat keys within the Subject. Quote shorthand for the shell. Here size goes from 28 to 40 by twos, excluding 30. Removing weight leaves its declared 400 on fresh choices. To generate 700 instead, use `mallestudio variants ink set 'weight=700'`.

```sh
mallestudio variants ink set 'size=28..40/2!30'
mallestudio variants ink drop weight
mallestudio variants ink --sample 7,8,9
```

**Replace the dimensions.** A normal `set` replaces each named rule in the effective map. It stores the complete result as `seedRules` in this Work’s Subject file. Other keys keep their rules even if source changes later. `drop` removes one or more existing rules. A locked Pair or `derive` can still supply a dropped value. `clear` removes the override and follows source again.

```sh
mallestudio variants ink clear
mallestudio variants ink set --replace --rules '{}'
mallestudio variants ink set --replace --rules '{"size":{"min":28,"max":40,"step":2},"gap":{"oneOf":[2,4]}}'
```

Use either shorthand or a JSON object with `--rules`. Commas list candidates, `*` uses all legal choices where supported and `!` lists exclusions. With `--replace`, omitted keys lose their rules. The empty map disables declarative generation and leaves `derive` active.

**Choose and tune.** Edits to the rules update defaults, visible Covers and hover previews without changing source or reloading the stage. They preserve tuning relative to the previous defaults and add no undo step. Select Seed 8, then tune its generated size of 40 to 42 in the same command.

```sh
mallestudio set ink.pattern 8 ink.size 42
mallestudio get ink.size --json
```

**Save only on request.** The following changes shared source. Check the `saved` and `notSaved` entries. Expect `ink.pattern.rules`, `ink.pattern` and `ink.size`. Sampling again shows the source generating size 40 and gap 4. The current size remains 42.

```sh
mallestudio save ink --json
mallestudio variants ink --sample 8
```

[Production](#production) uses the same effective rules and tuning from the default Work. A fresh build with its files renders 42 px type with 4 px spacing both before and after Save.

### Sliders

```ts
import type { SubjectConfig } from "mallestudio";

const config = {
  radius: [24, 0, 64],       // [default, min, max]
  spacing: [16, 0, 64, 2],   // [default, min, max, step]
  scale: 1.2,               // Infer the range and step
} satisfies SubjectConfig;
```

When a tuple omits its step, Dialstudio uses `0.01` for ranges up to 1, `0.1` up to 10, `1` up to 100, and `10` above 100. Bare numbers use these ranges:

| Starting value | Minimum | Maximum | Step |
| --- | --- | --- | --- |
| 0–1 | 0 | 1 | 0.01 |
| Greater than 1, up to 10 | 0 | Value × 3 | 0.1 |
| Greater than 10, up to 100 | 0 | Value × 3 | 1 |
| Greater than 100 | 0 | Value × 3 | 10 |
| Negative | Value × 3 | −Value × 3 | 1 |

Click or drag to adjust a slider. Focus it and press Enter to type a value, or hover over its number briefly and click. Values are clamped to the range.

A dot on the track marks the slider's default. Where the default falls under the label or the value, the dot drops to the track's bottom edge so the text does not hide it, and it stays there even on the default. A drag that crosses it holds there for 12 CSS pixels of pointer travel (`DEFAULT_DETENT_PX`) before carrying on, so you can go back to the default without aiming; let go inside that stretch and the value is the default exactly. The rest of the track stretches to make room, so both ends stay reachable. Clicks, keys and typed values have no detent.

### Back to the default

Controls without a track (checkboxes, text, selects, colors, images, transitions) show a reset button beside them while their value differs from the default, and none when it equals it. Clicking it sets the default as an ordinary change: it is kept in the Subject file like any other.

### Text and selects

```ts
import type { DialConfig } from "mallestudio";

const config = {
  title: "Hello",
  notes: { type: "text", default: "", placeholder: "Add a note…" },
  layout: {
    type: "select",
    options: [
      { value: "stack", label: "Stacked" },
      { value: "grid", label: "Grid" },
    ],
    default: "stack",
  },
} satisfies DialConfig;
```

Text fields grow up to five lines, then scroll. Enter inserts a line break. Use the explicit `text` form when a string should remain text, including strings that look like colors.

Select options accept strings or `{ value, label }` objects. The default is the first option's value, or `""` for an empty list. Empty selects are disabled.

### Colors

```ts
import type { DialConfig } from "mallestudio";

const config = {
  accent: "#a78bfa",
  highlight: "oklch(0.7 0.2 145 / 0.8)",
  background: { type: "color", default: "color(display-p3 1 0.35 0.15)" },
} satisfies DialConfig;
```

Hex, RGB, HSL, OKLCH, and Display P3 strings are detected automatically. Hex accepts 3, 4, 6, or 8 digits. Use an explicit color config for `transparent`.

Open the swatch and choose **OKLCH** for four independent sliders. **L** is lightness from 0 to 1. **C** is chroma, starting at 0. Its slider reaches 0.4 (100% in CSS) and expands for higher values. **H** is hue in degrees from 0 to 360. **A** is opacity from 0 to 1. Changing hue or lightness keeps chroma even when the display cannot reproduce the color. For example, setting H to 180 in `oklch(0.9043 0.0842 77.47 / 0.65)` gives `oklch(0.9043 0.0842 180 / 0.65)`.

The sample above the sliders shows the current color over a checkerboard so you can see its opacity. It follows edits and changes to a selected color token. The CSS field and token swatches stay in place when you switch formats.

The sliders show up to three decimal places for lightness and chroma, whole degrees for hue, and whole percentages for opacity. Drag a track or Tab to it and use the arrow keys. Each arrow press moves one displayed step (0.001, 0.001, 1°, or one percentage point). Hold Shift for ten steps.

Click a number or press Enter on its slider to see or type the full CSS value. For example, `77°` can open as `77.47` and `65%` opens as `0.65`. Enter or Tab applies an edit. Escape cancels it. Simply inspecting a value preserves its precision and any token reference.

**Hex** and **Display P3** use a two-dimensional color field with separate hue and opacity sliders. Converting to a smaller gamut reduces chroma while preserving lightness and hue. The CSS field accepts RGB and HSL text as entered. Subsequent picker edits use hex. The picker does not parse named colors, relative colors, or `calc()` expressions. It accepts CSS variables that refer to the page's color tokens (below).

#### Color tokens

A color control offers the page's **color tokens**, the CSS variables whose value on the root element is a color. They can be declared on `:root`, `html`, `:root[data-theme="dark"]` and similar selectors in any style sheet (including inside `@media`, `@supports` and `@layer`), or in the root's `style`. The workbench reads them from the page in the stage. It skips non-color values such as `--space: 12px` and Dialstudio's own `--dial-*` variables.

The swatches appear at the bottom of the picker in declaration order. Hover over a swatch or press Tab from the CSS field to see its variable name. A page without color tokens gets the picker alone.

```ts
const config = {
  tint: { type: "color", default: "#ff0000" },                  // offers every color token of the page
  accent: { type: "color", default: "var(--brand)", tokens: ["--brand", "--ink"] }, // these only
  muted: { type: "color", default: "#64748b", tokens: [] },     // none: the picker only
} satisfies DialConfig;
```

Choosing a token keeps a **reference** to it, `var(--brand)`, not its color: that string is the value in the Subject file and the value the component gets, so it can be used as is in CSS (`style={{ background: v.tint }}`) and follows the token wherever the page changes it, a theme switch or a hot-updated style sheet included. Where a color has to be computed with (a canvas, a library that parses colors), read it from the page: `getComputedStyle(document.documentElement).getPropertyValue("--brand")`. The control shows the token's current color and names the reference; when the token's value changes on the page, the control follows. The color field still picks a new color, starting from the token's: it then holds a color of its own. The row's text field takes `var(--brand)` or `--brand` too. A default can be a reference (`default: "var(--brand)"`) in the explicit form only; a plain string `"var(--brand)"` is text.

On every write, the page mirrors the names of the tokens each color control offers into its Subject file (`declared.controls.<key>.tokens`), and rewrites it when the names change; a token's value changing (a theme switch) does not touch the file. That is how the command line knows them without a browser (below). The control follows a token whose value changes through the page's style sheets (added, removed, hot-updated), the root's attributes (`style`, `class`, `data-theme`…) or the system's light or dark mode; a rule changed with `insertRule` is seen at the next of those. A color given in a form the picker cannot read (`rebeccapurple`, `color-mix(…)`) is offered as the browser computes it.

### Images

```ts
import type { DialConfig } from "mallestudio";

const config = {
  cover: {
    type: "image",
    options: [
      { value: "/images/coast.jpg", label: "Coast" },
      { value: "/images/mountains.jpg", label: "Mountains" },
    ],
  },
  avatar: { type: "image" },
} satisfies DialConfig;
```

Options accept URLs or `{ value, label }` objects. `default` selects the initial URL; otherwise the first option is selected. An image control without options starts empty. Removing an image returns `""`.

Upload or drop an image up to 10 MB. Dialstudio reads it locally as a data URL and sends nothing to a server. Uploaded choices last for the control's lifetime. The selected value is kept in the Subject's file like any other value, so a large upload makes a large file.

### Pairs

A pair adjusts two side-by-side numbers in one row: a left and a right spacing, or a position's X and Y. Each value has a key of its own, so the component reads it directly, and a name of its own in the sidebar (at most three CJK characters wide, in `structure.controls` under the value's key). The row shows only the two values and, when declared, the lock button at its right end; the pair's own label is not drawn, so each name should say on its own what it is ("上边距", not "上"). The pair's label still appears in `mallestudio list` and in the values' and the lock's accessible names.

```ts
const config = {
  padding: { type: "pair", of: { padLeft: 16, padRight: 16 }, range: [0, 64, 1], lock: "unlocked" },
  position: { type: "pair", of: { x: [0, -100, 100], y: [0, -50, 50] } },
} satisfies SubjectConfig;
// values.padLeft, values.padRight, values.padding (true while locked), values.x, values.y
```

`of` names the two values in the order they are drawn: a default, using the pair's `range` (`[min, max, step?]`), or `[default, min, max, step?]` with a range of its own. Each value is a short slider with the default dot and the detent. `lock` adds a lock button; its value is the starting state. While locked the two values are equal: dragging either moves both, and turning the lock on gives the second value the first one's. The lock's state is a value under the pair's own key, kept in the Subject file like any other. A pair with a lock has one range for both; one that starts locked has equal defaults. In a Section a pair takes one place.

### Positions

A position is a pair whose two values each have a range of their own. Upstream DialKit's XY pad (`type: "pad"`) was removed (#56): declaring one throws in development, with the pair that declares the same axes.

```ts
import type { SubjectConfig } from "mallestudio";

const config = {
  offset: { type: "pair", of: { offsetX: [0, -1, 1, 0.01], offsetY: [0, -1, 1, 0.01] } },
} satisfies SubjectConfig;
// values.offsetX, values.offsetY
```

Name the two values so each says on its own what it is, for example `mallestudio label hero.offsetX 水平` and `mallestudio label hero.offsetY 垂直`, or add the whole pair with `mallestudio add hero.offset pair offsetX=0,-1,1,0.01 offsetY=0,-1,1,0.01 --names 水平,垂直 --label 偏移`. A Subject file that still holds a pad's `{ x, y }` value loads as before: the value belongs to nothing declared, so it is left out, and the next write drops it.

### Transitions

```ts
import type { DialConfig } from "mallestudio";

const config = {
  spring: { type: "spring", visualDuration: 0.3, bounce: 0.2 },
  physics: { type: "spring", stiffness: 200, damping: 25, mass: 1 },
  easing: { type: "easing", duration: 0.3, ease: [0.25, 0.1, 0.25, 1] },
} satisfies DialConfig;
```

All three definitions open the same transition editor:

| Mode | Parameters |
| --- | --- |
| Easing | Duration and four Bézier coordinates; handles can be dragged or edited by keyboard |
| Time | `visualDuration` and `bounce` |
| Physics | `stiffness`, `damping`, and `mass` |

Switching modes restores the previous edits for that mode while the editor remains mounted.

On a page with replay only (`usePlaybarReplay` / `createPlaybarReplay`, see [Play bar](../README.md#play-bar)), a change in a transition editor replays the page once when it is done: when a drag lets go, when the mode switches, when an easing curve is entered. Nothing replays while dragging. Undo and redo that put a transition value back replay too. A change from the Subject's file (`mallestudio set`) does not. A page with a clock, or without replay, never replays by itself. The returned type is `TransitionConfig`, a union of `SpringConfig` and `EasingConfig`, because users can switch between them.

### Actions

```tsx
const values = useDialKit("Card", {
  shuffle: { type: "action" },
  shadowBlur: [12, 0, 40],
  resetShadow: { type: "action" },
}, {
  id: "card",
  onAction(key) {
    if (key === "shuffle") shuffleLayout();
    if (key === "resetShadow") resetShadow();
  },
});
```

Actions call `onAction` with their control key. They are not writable values. Action buttons stack vertically, including inside `ButtonGroup`. The button shows its label from the Subject's structure, else the `label` of its definition, else its key.

There are no folders in code: group controls in a Section of the Subject's structure. Use `defaultCollapsed` in panel options to close the entire panel.

## Controllers

Use `useDialKitController` in React and `createDialKitController` in vanilla. Vanilla's `createDialKit` is an alias for its controller factory.

| Member | Behavior |
| --- | --- |
| `values` | Resolved values: object in React, snapshot getter in vanilla |
| `getValues()` | Read the latest resolved snapshot |
| `setValue(key, value)` | Update one control by its key |
| `setValues(values)` | Apply a partial object of values in one update |
| `resetValues()` | Restore current config defaults and clear the active preset |
| `setOpen(open)` | Open or close this panel; opening also reveals its containing root |
| `getOpen()` | Read open state; `undefined` means the root default has not been initialized |

Programmatic edits update the active preset, or the base values when V1 is selected. Values follow the same rules as the controls: sliders clamp to their range and snap to their step, and a value of the wrong type is ignored with a console warning. Pass a new config object for an update. Changes to serialized data or the function reference of `derive` refresh the affected choices. When a default changes, values still at the old default take the new one and tuned values are kept; this applies to hot updates, `updateConfig`, and values read from a Subject file. Saved versions follow the same rule, so a version whose value equals the old default takes the new one. `setValues` does not trigger actions.

When the code changes under kept values (Ticket #6):

- A tuned slider or pair value is clamped to a narrowed range and snapped to the new step; a locked pair stays equal.
- A value that no longer fits goes back to the default: a dropdown option that was removed, a color token reference the control's `tokens` no longer lists, a value of a control that changed type. A token the page lacks right now is not a reason (tokens can load late or change with a media query), and a reference outside a control's declared `tokens` is refused when set.
- Text, checkbox, image (an upload need not be one of the options) and Transition values are kept while they are of the right type.
- A control removed from the code leaves the page, the sidebar and the Subject's `values` as soon as the page runs the new code, also when an agent's `mallestudio set` lands first. If it was tuned, its value is [retired](#retired-values), not lost: a control of the same key and type declared again (after a reload, a hot update, in another page) gets it back, reconciled by these rules.
- Following new code is not an undo step (a change to the file from elsewhere still is, as before).

### Vanilla lifecycle

Vanilla controllers additionally expose:

| Member | Behavior |
| --- | --- |
| `id` | The registered panel ID |
| `subscribe(callback, immediate?)` | Receive snapshots; calls immediately by default and returns an unsubscribe function |
| `updateConfig(config, options?)` | Reconcile new definitions while retaining compatible edits; pass options to change them too |
| `destroy()` | Release this registration and its subscriptions; safe to call twice |

Snapshots are plain objects. Read them again after updates or use a subscription. Destroying a root removes the UI; destroy its controllers separately to release their registrations.

For a renderer that reads several Subjects, use `DialStore.subscribeSubjects([ink.id, paper.id], draw)` from `mallestudio/vanilla`. Call `draw()` once for the initial frame. After that the callback runs once per update, even when a Seed selection changes both Subjects. Read `ink.values` and `paper.values` inside the callback. Call the returned unsubscribe function when the renderer stops or its group changes.

## Workbench detection

Import `isInWorkbench` from `mallestudio` or `mallestudio/vanilla`. The browser build exposes `DialKit.isInWorkbench()`. The synchronous result is true inside the same-origin Stage or a read-only preview. It is false in the top-level host, standalone pages, unrelated frames, server rendering and production. It describes placement only and grants no write access.

Use it for page-owned UI such as navigation. In React, read it after mounting if the page is server-rendered. Always register Subjects. The default root already suppresses its panel in the Stage.

```js
import { isInWorkbench } from "mallestudio/vanilla";

document.querySelector("nav").hidden = isInWorkbench();
```

## Stage aspect

A page made for a fixed aspect, such as a 3:4 poster, declares it, and the workbench sizes the stage to it: the stage is the largest box of that aspect that fits the stage area (above the play bar, if the page has one), centred, with the surround colour (`--dialstudio-surround` in theme.css) around it. The stage is the page's viewport, so the page sees a 3:4 window, and `vw`, `vh`, `position: fixed` and media queries follow it. The aspect holds as the window, the sidebar (collapsed, expanded, a new width) or the play bar change the room. It is the page's, not a Subject's value: it is not in any Subject file and the command line does not see it.

The stage and hovered Seed preview round the fitted width and height to the nearest CSS pixel before centring. At fractional display scales the workbench also aligns the top and left edges to device pixels. This keeps the iframe edges aligned with the page viewport, even when the available space is odd. Transparent pages still show `--dialstudio-stage-bg` (white by default). Multiview and Seed Covers keep the page’s body margin, including a margin of zero for artwork that reaches the edges.

```tsx
import { useStageAspect } from "mallestudio";

function Poster() {
  useStageAspect("3:4"); // while mounted; null declares none
  return <main style={{ height: "100vh" }}>…</main>;
}
```

```js
import { setStageAspect } from "mallestudio/vanilla";

const aspect = setStageAspect("3:4");
aspect.destroy(); // take it back
```

Both write the declaration on the page's root element, which a page can also do in its HTML, with no script: `<html data-dialstudio-aspect="3:4">`. The workbench reads it each time the stage loads a page and follows changes to it while the page runs.

- **Form**: width:height, `"3:4"`; decimals are allowed (`"1.91:1"`). Anything else is no declaration: it warns once in development (from the page for `useStageAspect` and `setStageAspect`, from the workbench for the attribute), and the stage fills the stage area unless an earlier declaration is still in place.
- **Several**: the latest declaration wins; taking it back restores the one before, and the last one taken back restores what the HTML said.
- **No declaration**: the stage fills the stage area, as without this feature.
- **Opened directly**: the page fills its window as any page does; the declaration does nothing outside the workbench.
- **Production**: there is no stage, so a declaration has no effect; the `production` entries' `useStageAspect` and `setStageAspect` do nothing at all.
- **Another page in the stage**: the stage keeps its aspect while the next page loads, then takes the new page's declaration when it has loaded; a page without one gets the whole stage area back. A page whose code runs only after it has loaded (Next.js in development) gets the whole stage area until its declaration arrives; put the attribute in its HTML (`<html data-dialstudio-aspect="3:4">` in the root layout) to have the aspect as soon as it has loaded.

## Studio manifest

A Studio groups Works served by one development server. A Work pairs a page URL with its own set of current values. Create `dialstudio/studio.json` in the project root to declare that set.

```json
{
  "works": [
    { "id": "day", "title": "Day", "url": "/scene.html?mode=sky#art", "aspect": "16:9" },
    { "id": "night", "title": "Night", "url": "/scene.html?mode=sky#art", "aspect": "4:5" }
  ]
}
```

The required `id` names the Work directory. Start with an ASCII letter and use up to 63 additional letters, digits, underscores or hyphens. Work ids are unique ignoring case. Use their exact spelling in commands and paths. The lowercase `default` names the legacy Work. Device names, links in the data path and duplicate ids are rejected. Give each Work a nonempty `title` and a same-origin `url` starting with a single slash. Include any server base path in that URL. Page query parameters and fragments stay intact. The optional `aspect` is a positive width-to-height ratio.

Open `<base>__dialstudio?work=day` to edit a named Work directly. The workbench uses its page URL from the manifest. An unknown id cannot open or update the default Work.

The development host exposes the checked manifest at `<base>__dialstudio/studio.json`. A missing manifest yields an empty list. An invalid manifest reports an error. A stage frame identifies a Work with `data-dialstudio-work`. The bridge reads that id once, before registration, and makes one synchronous same-origin request for the Work's files. An incomplete Subject file or an unavailable host keeps the first render read-only. The page retries and reloads with a complete snapshot before it accepts edits. If a manifest is mid-save during an edit, the live bridge resynchronizes after recovery. A named Work must still be listed when a queued edit commits or when Save changes writes its shared page source. The Vite and standalone writers both check this selection. A frame with `data-dialstudio-preview` reads the same snapshot without subscribing, writing files or installing a source writer.

Vite, the Next.js proxy and the server for unbundled sites use these rules during development. A page opened directly without a Work selection and a production build still use the default Work. Page source and the defaults declared in it are shared when different Works use the same module.

### Multiview

With a nonempty manifest, open `<base>__dialstudio` to compare the Works. Multiview fits their Covers together automatically. A page's own [stage aspect](#stage-aspect) takes precedence over the manifest, including when it changes on the stage. Without either declaration the Cover uses 16:10 and the stage fills the available space.

- Drag or scroll with two fingers to pan. Pinch or hold Cmd or Ctrl while scrolling to zoom around the pointer.
- Use the arrow keys to pan, `+` and `-` to zoom, and `0` or Home to fit the Works again.
- Click or tap a Cover to enter the stage, or use Tab and Enter or Space. The back arrow and Esc return to the same view and focus the Work you left.

You can open a Work before its Cover finishes loading. Returning to Multiview closes the stage and ends its undo history. If a recently visited Work needs a new Cover, it goes first, even after another quick visit. The next captures follow the visible area as you zoom and pan, starting near its centre. Up to four temporary read-only pages can render at once. Pages still drawing and those with canvas or video share two slots to limit pressure on graphics contexts and decoders.

On opening or returning to Multiview, Dialstudio compares the Subject snapshots and the Work addresses (including query and fragment) and aspects with those used for capture. Chrome records which local assets the page loaded. The workbench checks their versions with small HEAD requests, including shared stylesheets, fonts, scripts and images. Reload the workbench to pick up edits made while you stay in Multiview.

IndexedDB holds the resulting JPEGs, aspects, Work ids and revision metadata within the browser origin and project. It never stores Subject values or inactive Seed choices. Removing a Work from the manifest retires its picture on the next overview. You can clear the site's browser storage to discard all its Covers. If storage is unavailable, full or damaged, Multiview renders the pages again. No cache files go into the project.

The Vite plugin checks optimized imports and inlined stylesheets as well as ordinary files. The forwarding proxy verifies an eligible page or asset by fetching it again from the local development server and comparing the response bytes. The browser keeps only an opaque reference for that request. If a local CSS file changes before Vite notices, the plugin waits up to 500 ms for the file event before invalidating the transform itself. When the proxy still receives the old bytes for an edited project stylesheet, it briefly retries that request before recapturing. Unchanged files need no retries. Restarting Vite or the forwarding proxy starts a new set of checks and refreshes the Covers.

A capture with unverifiable dependencies, such as an external stylesheet, a worker's imports, an authenticated proxy request or a partial media stream through the proxy, can appear in the overview but will be drawn again on the next visit. A static server restarted on the same origin can reuse its Covers across browser launches.

A project without a manifest opens directly on the default stage. Existing `?page=` links still open a page with the implicit default values directory. An explicit `?work=` always selects by manifest id.

#### Cover loading measurements

These Chrome timings are in seconds from navigation, including image decode and two animation frames. Each cell shows the median of three runs before the change and one matched run after it. The viewport was 1,540 × 940 CSS pixels at device pixel ratio 1. Fitting shows every Work. Two Ctrl-wheel zooms at the same point left 45 visible. Refresh uses the same browser profile and origin.

| Works and view | First visible | Centre | Visible set | All Works |
| --- | ---: | ---: | ---: | ---: |
| 240, fit | 1.12 → 1.20 | 59.89 → 1.20 | 107.03 → 59.97 | 107.03 → 59.97 |
| 240, refresh | 0.96 → 0.57 | 58.93 → 0.63 | 106.13 → 0.68 | 106.13 → 0.68 |
| 240, zoomed | 41.11 → 1.09 | 64.63 → 1.95 | 78.00 → 11.44 | 105.76 → 59.43 |
| 12, fit | 0.86 → 0.61 | 0.86 → 1.14 | 4.46 → 4.26 | 4.46 → 4.26 |
| 12, refresh | 0.52 → 0.09 | 0.52 → 0.09 | 3.89 → 0.11 | 3.89 → 0.11 |

The dense Studio used one real page with 240 independently tuned Works and six aspect ratios. All 240 encoded JPEGs matched their earlier bytes in each view. The 12-Work Studio used different pages with asynchronous drawing, canvas, video and WebGL. Animated frames can differ, so each run checked the scene content, source dimensions, JPEG dimensions, chroma sampling and quantization tables. The first 45 pictures after zooming were all visible, up from zero in the earlier run. Neither refresh loaded an artwork page. The first fitted picture in the dense Studio took 0.09 s longer, while the centre picture appeared nearly 59 s sooner.

#### Drawing Covers

Multiview renders each Work in a read-only page with a 1,024 px long edge. It captures a JPEG with a 768 px long edge at quality 0.92. A Seed Cover uses the stage viewport and a long edge of up to 320 px at the same quality. The sidebar, play bar and timeline dock stay out of the picture. A live hover preview follows the stage clock independently of still capture.

For ordinary pages, the renderer waits for page load, painting, fonts and visible video decoding. When a movie fails to decode, the renderer uses its poster if available. Without a readable frame or poster, it keeps the previous Cover or leaves it unset. It cannot infer when a custom animation has reached a meaningful frame. For a scene that needs more time, put `data-dialstudio-loading` on `<html>` before page load finishes. Remove it after drawing the frame you want. For example, a page can fetch and draw an illustration asynchronously.

```html
<html data-dialstudio-loading>
  <body>
    <canvas width="640" height="480"></canvas>
    <script type="module">
      const image = new Image()
      image.src = '/illustration.png'
      await image.decode()
      document.querySelector('canvas').getContext('2d').drawImage(image, 0, 0)
      document.documentElement.removeAttribute('data-dialstudio-loading')
    </script>
  </body>
</html>
```

For WebGL, keep the drawing buffer readable until capture. A renderer that clears the buffer after presenting a frame can request `preserveDrawingBuffer: true` when creating its preview context. Use same-origin assets or allow canvas readback with CORS. If the page fails to load in 12 seconds or drawing is still pending after 15 seconds, the workbench warns in the console and leaves the Cover unset or keeps its previous picture. You can open the Work while it loads. Navigating away cancels the pending capture. A preview frame can also be a live Seed preview, so avoid stopping its clock just because it carries `data-dialstudio-preview`.

### Choosing a Work

Subject commands use the nearest project with `dialstudio/studio.json` or `dialstudio/works/`, unless you supply `--root <project>`. Without a manifest, only `default` is available. With a manifest, omit `--work` only if the manifest lists `default`. The id must match exactly, even on case-insensitive disks. A missing Subject in the selected Work stays missing even if another Work has it.

```sh
mallestudio list --work day
mallestudio get card.radius --work=night --json
mallestudio batch --work night '[["label","card.radius","圆角"],["set","card:圆角","20"]]'
```

For edits, put `--` before the first positional argument to end global options. In `list`, `--` remains a search term. For example, `mallestudio set --work day -- hero.title --work=night` sets the title in `day` to the text `--work=night`. In `set`, put `--work day` before, after or between complete key/value pairs. In a value position, `--` is literal text and a bare `--work` remains a color token or literal text, as in `mallestudio set hero.tint --work hero.size 42 --json`. In a batch, put the separator in the step that needs it.

The Work selection covers every step of a batch. Its value changes form one undo step in that Work, even across Subjects. Undo leaves labels and other structure in place.

- `list` and `get` read the selected Work. `set`, `move`, `label`, `hint`, `section`, `archive`, `restore` and `discard` change only its Subject files. Only pages editing that Work receive the command's value changes.
- `add` and `copy` create or update Subject data in the selected Work and add declarations to the shared source. Other Works using the code see the declarations on a hot update or reload. Give controls their labels, hints and Sections separately in each Work.
- `save` (including `--all`) and **Save changes** in the workbench use the selected Work's current values as new defaults in the shared source. Untouched controls in other Works follow the new defaults on reconciliation. Tuned values stay independent.

Source edits take a project-wide publication guard. The CLI also takes the selected Work's guard while it publishes Subject files. Value edits in other Works can continue. After waiting, writers recheck the Work and the source files they relied on, including imports and re-exports. Vite resolves imports again through its plugins. The CLI and standalone writer use the current files and project aliases. The CLI rechecks its Subject files after staging. If an input changed, inspect the reported conflict and retry against the current files. External editors do not take these guards.

## Current values

Every Subject has a key, its `id`, which reconnects it across mounts. Several places that declare the same key with the same label and controls are one Subject rendered several times and share one set of values. A different declaration under a key already taken throws in development (a warning in production, where the most recent one is used). In a production build a missing `id` is not checked: that panel gets a generated one and starts fresh when it is mounted again.

While the [Vite plugin](#save-changes) serves the page, or the dev proxy does (Next.js with `withDialKit`, a site without a bundler with `mallestudio serve`; see [the workbench elsewhere](#the-workbench-with-nextjs-and-without-a-bundler)), each change to a Subject's values is kept in `dialstudio/works/<work>/<id>.json` (using `default` for an implicit Work) at the project root, the only place current values are kept: the values in your code are defaults. The file holds the values, the defaults they were reconciled against, the Subject's structure, and its declaration as the page last saw it, which the command line checks values against:

```json
{
  "values": { "radius": 32 },
  "defaults": { "radius": 24 },
  "structure": {
    "sections": [{ "label": "形状", "controls": ["radius"] }],
    "controls": { "radius": { "label": "圆角", "hint": "卡片四角的半径" } }
  },
  "declared": {
    "label": "Card",
    "controls": { "radius": { "type": "slider", "min": 0, "max": 64, "step": 1 } }
  }
}
```

The page rewrites `declared` whenever the code changes, and writes `structure` back as it read it; edit `values` and `structure`. A file can also hold `retired`, the tuned values of controls that left the code ([Retired values](#retired-values)). Projects without a Studio manifest use a single Work named `default`. A file appears as soon as the page registers the panel; writes during a drag are coalesced to at most one every 200 ms per Subject, and the last values are always written. The files are in no module graph, so writing one never causes a hot update. A reload or a dev server restart reads them back, and an edit to a file on disk shows up in the open page; deleting one returns the panel to its defaults. Commit the folder to keep values with the code. The `id` must start with a letter and use only letters, digits, `-` and `_` (up to 64), or the panel's values stay in memory with a warning; a panel without an `id` is not kept, and warns once. The file is the same on every setup. In development without the plugin or the proxy (a Next.js page opened on `next dev`'s own port, a page another dev server serves), values live in memory for the page's lifetime. A production page reads the files' current values and writes nothing (see [Production](#production)). Open state is never written.

### The workbench with Next.js and without a bundler

Vite serves the workbench itself. For Next.js and for sites without a bundler, Dialstudio runs a small dev proxy on this computer instead: it serves the workbench at `/__dialstudio`, keeps the Subject files, and puts a short script at the top of each HTML page it passes on, which connects the page to them. The page and the workbench come from one origin, which the workbench needs.

- **Next.js**: `withDialKit` starts the proxy with `next dev` and prints `[mallestudio] Workbench: http://localhost:<port>/__dialstudio`. The proxy forwards every other request to `next dev`, WebSocket hot updates included. Values are kept for pages opened through the proxy's port, not on `next dev`'s own. The port is the one the project used last (kept in `node_modules/.cache/dialstudio/workbench.json`), or a free one; `withDialKit(nextConfig, { workbenchPort: 4000 })` fixes it.
- **No bundler**: `npx mallestudio serve [<folder>] [--port <n>]` serves the folder (default: the current one) as a static site and prints `Page:` and `Workbench:` addresses. Values go in `<folder>/dialstudio/`. Files and folders whose names start with `.` are not served, and nothing outside the folder is, so a page that loads `../shared/x.js` needs the parent folder served. A plain site has no hot updates; reload the stage to see code changes.

For static assets, `mallestudio serve` accepts one byte range per GET request. A request such as `Range: bytes=128-191` returns those 64 bytes with status 206 if the file is long enough. Open-ended and suffix ranges work too. A range outside the file returns 416. Invalid or multipart ranges fall back to the full file. HEAD returns the full file's headers without a body. HTML pages that receive the workbench script are always sent whole.

The proxy listens on `localhost` only and answers only requests addressed to `localhost`, `127.0.0.1` or `[::1]`; it takes a Subject file only from a page of its own origin.

### Production

A production page has the current values in the Subject files and none of the workbench: no panel, sidebar, play bar, timeline dock, label check, Subject file bridge or interface fonts. It reads the default Work’s `values`, `defaults` and optional `seedState` and `seedRules`. An override, including an empty map, takes precedence over source rules. The page still runs `derive` last during generation. It generates fresh defaults for the file's Seed and keeps valid tuning. Legacy files use their recorded defaults for comparison. Without a file the declared Seed generates the first values. Pending callbacks resolve in memory, including during server rendering and hydration. Sections, labels and `declared` stay behind. The page writes nothing, and `setValue` changes values only until it reloads.

- **Vite**: `vite build` with `dialkit()` in the config puts the values of `dialstudio/works/default/` into the build, read when the build starts. Without the plugin the page shows the defaults.
- **Next.js**: `next build` with `withDialKit` does the same, through `env` (`DIALSTUDIO_VALUES`); the server-rendered HTML already has the current values.
- **webpack and Rspack**: a build with `dialkit()` from `mallestudio/webpack` does the same, through `DefinePlugin`.
- **No bundler**: the vendored browser build, on any server other than `mallestudio serve`, reads `/dialstudio/works/default/<id>.json` when a Subject is created, so deploy the `dialstudio/` folder with the site. The request is synchronous, so the first values the page draws are the current ones; a Subject without a file keeps its defaults. For a site under a sub-path, say where the folder's parent is on the script tag: `<script src="vendor/mallestudio/browser.global.js" data-dialstudio-root="/my-site/"></script>`. The browser build itself is the same file as in development; it draws nothing there because no dev server put its bridge in the page.

`mallestudio` and `mallestudio/vanilla` have a `production` export condition, which Vite, webpack, Turbopack and esbuild (with `conditions: ["production"]`) pick for production builds; it is the same API, with every component that draws the workbench rendering nothing (`productionEnabled` has no effect there). `mallestudio/styles.css` resolves to an empty stylesheet in production. Values change in production only when the files change and the site is built (or, without a bundler, deployed) again.

### Sections, labels and hints

`structure` says how the sidebar shows the Subject (docs/adr/0003):

- `sections`: a list of `{ "label", "controls" }`, in the order shown; `controls` lists control keys in their order. Sections are one level: a Section lists control keys, never another Section. `"collapsed": true` makes the sidebar start with that Section closed (all start open otherwise). People can still open and close it; when the field itself changes (`mallestudio section … --collapsed` or `--expanded`), an open page closes or opens the Section at once, and other changes to the structure leave it as the person set it.
- `controls`: by control key, its `label` (shown in the sidebar, Chinese by default) and `hint` (shown when the pointer rests on the control).
- `archived`: `true` when the Subject is archived (see [Archiving](#archiving)). Absent otherwise.

Controls in no Section come first, in the order the code declares them, then each Section. A key the code does not declare is ignored; a key listed in two Sections stays in the first, and a Section without a label is skipped, each with a warning. Empty Sections are not shown. A control with no label shows its key and, in development with the plugin running, warns once.

#### Label limits

A Subject's label is in English: printable ASCII only (letters, digits, spaces, `-`, `_`, `&` and the other punctuation on the keyboard), so the initials bar can show its first letter. The labels of controls, Sections, options and the values of a pair are Chinese by default and may use any character.

A label is kept short and natural: an explanation goes in the hint, not the label. Each kind has a limit on how wide it is drawn, counted in CJK characters (one CJK character or full-width punctuation mark is 1; a Latin letter is about 0.6, a space about 0.3; the second of two full-width punctuation marks in a row is 0.5): a control 7, a select option 12, the name of one value of a pair 5 (it shares a short track with the value, and the pair's own label is not drawn beside it), a Subject 18, an action's button 20 and a Section 22. Each is the room the narrowest place that kind of label is drawn leaves, measured in the sidebar (`docs/label-limits.md`). The limits are `LABEL_LIMITS` in `src/label-limits.ts`, exported from `mallestudio/store` with `estimateLabelWidth`.

- Every command that writes a label (`add`, `label`, `move --section`, `section --rename`, `copy`, a new Subject, a select's option labels) refuses one over its limit with the limit, the label's width and, for a control or button, the `--hint` (or `mallestudio hint`) to put the explanation in. The command line estimates the width from the characters, since it has no browser. A Subject label that is not English (a new Subject, `copy --label`, `label <subject>`) is refused with one line and an English example made from the key, and nothing is written:

  ```
  error: footer: the label "页脚" is not English, and a Subject label is English only (letters, digits, spaces and ASCII punctuation); write it in English, for example "Footer"
  ```

- In development, the page measures every label it shows in the font it is drawn in and lists the ones over their limit, and a Subject label that is not English, above the Subject's controls and in the console, naming the Subject and the control: a label written into the file by hand, a Subject label (in the code, mirrored into its file) or an option label in the code. Production builds check nothing.
- Labels are never cut off with an ellipsis; one over its limit is drawn whole.

Edits to `structure` reach the open page like edits to values, at once and without a reload or a hot update, and change neither values nor code: the path of a value is the Subject key and the control key, whichever Section the control is in, and renaming a label keeps its value. The page never changes `structure` itself; when it writes the file it keeps what is on disk.

### Retired values

When a tuned control leaves the code (an agent's refactor, an edit undone later), its value moves to `retired` in the Subject's file, with the default it was tuned from and the declaration it had (issue #74). A retired value applies to nothing and the sidebar does not show it. A control whose value equals its default is not retired: it would come back at its default anyway.

```json
{
  "values": { "gap": 12 },
  "retired": {
    "size": { "value": 70, "default": 40, "control": { "type": "slider", "min": 0, "max": 100, "step": 1 } },
    "padding": { "value": true, "default": false, "control": { "type": "pair", "keys": ["padLeft", "padRight"], "ranges": [[0, 64, 1], [0, 64, 1]], "lock": "unlocked" } },
    "padLeft": { "value": 30, "default": 16, "control": { "type": "slider", "min": 0, "max": 64, "step": 1 }, "pair": "padding" }
  }
}
```

Entries are per value key, like `values`: a pair's two values are each a slider over its own range, with `pair` naming the pair, and the pair's own key holds its lock's state. A color keeps a token reference as the reference (`var(--brand)`), a Transition its whole value.

When the code declares a control of a retired key again with the same type (a pair's value counts as a slider), the value comes back as the current value, in the page and the sidebar and then in `values`, and its entry goes. It is reconciled like any kept value ([the rules above](#controllers)): clamped to a narrowed range and snapped to the step, back to the default when its dropdown option or color token is gone, a locked pair made equal. Declared again with another type, it does not come back and stays retired. `mallestudio add` of a retired key does the same: with a compatible type the file takes the retired value back (`back from retired: card.size = 70`), and the page reconciles it against the new default. A value retired from a file without `declared` comes back only as the same kind of data (a number as a number). A file without `defaults` cannot tell tuned from untouched, so all its removed values are retired. There is one entry per key: a tuned value of the same key retired later replaces it. Retiring and coming back are not steps of undo.

The page retires values whenever it meets the new code: on load, on a hot update, and when the file changes on disk. So an agent's `mallestudio set` written to the file as it was before the page retired a value does not bring the value back into `values`: the page retires it again. The page's writes and changes made elsewhere are merged entry by entry in `retired` as in `values`, so neither undoes the other.

`mallestudio list` and `get` show a Subject's retired values after its controls, one `retired` line each with the declaration its control had (`--json`: `retired` on the Subject, absent when it has none); `set` on one says it is retired. Nothing deletes a retired value except `mallestudio discard`, which the command line never runs by itself; an agent asks first, since a discarded value cannot come back. `mallestudio save` writes only declared values into the source, so retired values stay in the file.

```sh
mallestudio discard card.size       # card.size discarded (was 70)
mallestudio discard card            # every retired value of card, one line each; or: card has no retired values
mallestudio discard card hero.gap   # several at once, checked before anything is written; --json reports each
```

```
card "Card"
  visible "显示" = true (default) toggle
  retired size "大小" = 70 (default 40) slider 0..100 step 1
  retired padLeft "左边距" = 30 (default 16) slider 0..64 step 1, value of padding
```

### From the command line

`mallestudio list`, `get` and `set` read and change these files, from the project folder or any folder in it (or with `--root <project>`). A control is named `<subject>.<control>`, the Subject key followed by the control key. None of them changes the code; [`mallestudio save`](#saving) is the one command that writes current values into it as defaults.

```sh
mallestudio list [<text>]                # every Subject, Section and control; <text> keeps the ones whose label, key or Section contains it
mallestudio list --brief card             # inspect structure, labels and capacity without values
mallestudio get card.radius              # card.radius = 32 (default 24)
mallestudio set card.radius 40           # card.radius 32 → 40
mallestudio set card:圆角 40             # the same control by its exact label in Card
mallestudio set card.radius 40 card.visible false   # several at once, all or none
```

`set` accepts an exact `<subject>:<label>` as well as a key. Quote the whole argument when the label contains spaces. The label must identify exactly one live control in that Subject. Ambiguous labels list the candidate keys. Missing or retired-only labels stop the entire command. Output uses the canonical key in either case. Naming the same control by label and key with conflicting values rejects the whole command. Repeating the same parsed value reports it once.

When one request changes several Subjects, put the key/value pairs in one `set`. All values are checked before writing any files. The Workbench undoes the command in one step. A second `set` has its own step even if it runs immediately after the first.

`list` prints one line per Subject, `key "label"`, then one line per control, `key "label" = value (default …) type and range`, ending with `hint "…"` when it has one; a control without a label shows `(no label)`. Controls come in the order the sidebar shows them, and those in a Section follow a `section "<label>"` line, indented:

```
card "Card"
  visible "显示" = true (default) toggle
  section "形状"
    radius "圆角" = 32 (default 24) slider 0..64 step 1 hint "卡片四角的半径"
```

`--json` gives the same structured: each Subject has `sections`, and each control `label`, `hint` and `section` (null when it has none). `set` checks each value against the declaration: a slider value outside its range, a value of the wrong type, an option that does not exist or an unknown key is refused with one line saying why, exit code 1, and nothing is written. A slider value off its step is rounded and the output says so. Transitions take JSON; text and image controls take any string. A color takes a color, or one of the page's color tokens by name, `mallestudio set card.tint --brand` (or `var(--brand)`), which is kept as the reference `var(--brand)`; `list` shows a color's tokens (`color tokens --brand|--ink`). The tokens are the names the page last listed in the Subject file: a name it does not have is refused with the nearest name or the list, and so is a token for a file the page has not listed tokens in yet (open the page once). A Subject whose file has no `declared` yet (written before this version) is checked against the type of its defaults only.

When the page is running with the Vite plugin or through the dev proxy (Next.js, a site without a bundler), the dev server sees the file change: the page shows the new value at once, without a reload or a hot update, and the control flashes briefly. A control the user is dragging, or changed a moment ago and not yet written, keeps the user's value, which then goes back to the file; the command's other values still apply. When the page is not running, `set` just writes the file, and the page reads it on its next load.

`list --brief [<text>]` keeps keys, labels, types, Sections, hints, pairs, color token names, capacity warnings and archive and retirement markers. It omits current values, defaults and individual slider ranges. Use `get` or the ordinary listing to check values and limits.

#### Combining commands

Use `batch` for one request that mixes value and layout edits, or a known sequence of organizing commands. Supply one JSON array. Each step is an array of strings beginning with `list`, `get`, `set`, `move`, `label`, `hint` or `section`. Quote numeric values too.

```sh
mallestudio batch '[["label","card.radius","圆角"],["set","card:圆角","20"],["get","card.radius"]]'
```

The second step sees the new label and the third sees the new value. Text replies appear in order after success. Put `--root`, `--work` and `--json` on `batch` itself. JSON output is an array of the individual JSON replies. A text step may use `--brief` on `list` or an organizing command.

Validation happens in memory. A rejected step reports its position, starting at 1, without publishing earlier edits or replies. The CLI checks for intervening edits to the files it is about to replace, then publishes at most one file per changed Subject. If a running page writes during staging, the CLI rechecks the affected files and stops on a conflict. A page waiting for a CLI write merges its own pending values with the result. A net no-op leaves the file intact. Undo restores the previous values in one step and leaves the new structure in place. Use separate commands if the user needs intermediate states or separate undo steps. Source edits, Save, archive, restore and discard use their own commands.

When the CLI and the running dev server share the same OS temporary directory, [short-lived notifications](adr/0002-sidecar-json-as-only-persistence.md#rapid-cli-edits-31) preserve the order of rapid value changes even while the server is busy. Each command has its own ID, so two commands can share a timestamp and still undo separately. If those notifications are unavailable, the page follows the files and may miss intermediate values overwritten before it can read them.

#### Preset interfaces

For custom preset interfaces (the timeline's Versions menu uses these), use `DialStore.savePreset`, `loadPreset`, `deletePreset`, `renamePreset`, `getPresets`, `getActivePresetId`, and `clearActivePreset`. `renamePreset(id, null, name)` renames V1. `hasEdits(id)` says whether the visible values differ from what the selected version holds, and `keepEdits(id)` makes them part of it. Presets last for the page's lifetime.

### Adding controls and Subjects

`mallestudio add` adds a control in one step: it puts the declaration into the config of the Subject with that key in the source (found by key, in `.js`, `.jsx`, `.ts`, `.tsx` and inline `<script>`, never by line), writes the label, hint and Section into the Subject's file with its value, default and declaration, and prints the path to read the value by. What is left is wiring the value into the component. If the source or Subject changes before publication, the command stops so the next attempt can use the new contents.

```sh
mallestudio add card.shadow slider 12 0 40 --label 阴影 --section 外观 --hint 卡片投影的模糊半径
# added card.shadow slider 12 (0..40 step 1) "阴影" in section "外观" (src/Card.tsx:9)
# in code: card.shadow
```

| Type | Values | Declared as |
| --- | --- | --- |
| `slider` | `<default> <min> <max> [<step>]` | `[12, 0, 40]` |
| `seed` | `[<default>] [--rules '<json>']` | `{ type: "seed", default: 7 }` with optional [rules](#variants-commands) |
| `toggle` | `[true\|false]` (false) | `true` |
| `text` | `[<default>]` | `'Hello'` |
| `color` | `[<default>]` (`#000000`), a color or a color token as `var(--brand)` | `'#223344'`; a token `{ type: 'color', default: 'var(--brand)' }` |
| `select` | `<option>...`, each `value` or `value=label`; `--default <value>` (the first) | `{ type: 'select', options: [...] }` |
| `image` | `[<url>...]`; `--default <url>` | `{ type: 'image', options: [...] }` |
| `pair` | `<key>=<default> <key>=<default> <min> <max> [<step>]`, or `<key>=<default>,<min>,<max>[,<step>]` twice; `--names <value name>,<value name>` (required); `--lock` or `--locked` | `{ type: 'pair', of: { padLeft: 16, padRight: 16 }, range: [0, 64], lock: 'unlocked' }` |
| `transition` | `[<json>]` (a spring, 0.3 s, bounce 0.2) | `{ type: 'spring', visualDuration: 0.3, bounce: 0.2 }` |
| `action` | none | `{ type: 'action' }` |

`--label` is required; `--section` puts the control in that Section, made at the end if there is none by that label; without it the control is in no Section. The control key is letters, digits and `_`, starting with a letter. A key the Subject already has, a value outside its range or of the wrong type, an unknown type or Subject: refused with one line saying why, and neither the source nor the file changes. The source and the Subject file are written together, the file first. `in code:` is how the declaring call's result is named: `card.shadow` for `const card = useDialKit(...)`, `card.values.shadow` for `const card = createDialKit(...)`. `--json` gives the same as an object.

A config the command cannot change, such as one built by a function call, is refused with the line to write into it by hand; then `--no-code` records the label, Section and value without touching the source. A config held in a constant, also an imported one, is changed where the constant is defined.

A Section holds at most 12 controls and a Subject at most 8 Sections (`MAX_CONTROLS_PER_SECTION` and `MAX_SECTIONS_PER_SUBJECT` in `src/capacity.ts`, exported from `mallestudio/store`): a full Subject with one full Section open fits the sidebar at 1280×720 without scrolling (`docs/label-limits.md`); `add` refuses a control that would go past either.

A new Subject goes beside an existing one, in the same component or scope, or after the imports of a vanilla module that imports `mallestudio/vanilla`:

```sh
mallestudio add footer --label Footer --beside hero    # const footer = useDialKit('Footer', {}, { id: 'footer' }); after hero's
mallestudio add panel --label Panel --file src/scene.js # in a file with one Subject, or a vanilla module
```

A React file with no Subject yet is refused with the line to put in the component, since a hook must go inside one. The variable is the key, or the key with `Params` after it when the file already uses that name.

The running page follows: the Subject file reaches it as with `set`, and the source change as a hot update (React Fast Refresh, Next.js) or a reload (a module that accepts no hot update). `mallestudio serve` reloads its pages when any of the site's files changes (not `dialstudio/`, dot-files or `node_modules`), since a site without a bundler has no hot update; where the system cannot watch a folder tree it says so once and pages must be reloaded by hand.

### Organizing

In `move`, give the Subject on the first key. Later bare keys refer to that Subject, including the anchor for `--before` or `--after`. For example, `mallestudio move card.shadow tint --section 外观` has the same effect as spelling out both paths. A move across Subjects is refused.

For scripted changes, place `--brief` immediately after `move`, `label`, `hint` or `section`. The command prints `ok` on success and keeps the usual exit code and full error message on refusal. Use the normal reply to see the change or `--json` for structured output. Combining `--brief` and `--json` is an error.

Moving, ordering, relabelling and Sections are data (docs/adr/0003): these commands change only `structure` in the Subject's file, never the source, so a running page's sidebar follows at once with no reload or hot update, and no value changes.

```sh
mallestudio move card.shadow card.tint --section 外观      # moved card.shadow, card.tint into section "外观"
mallestudio move card.shadow --section 外观 --before card.tint   # or --after; a new label makes the Section
mallestudio move card.tint --after shadow                   # without --section: within the Section of shadow
mallestudio move card.visible --no-section                  # back among the controls in no Section
mallestudio label card.radius 圆角                           # card.radius "半径" → "圆角"
mallestudio hint card.radius 卡片四角的半径                   # no text removes the hint
mallestudio section card 外观 --rename 样式                   # card section "外观" → "样式"
mallestudio section card 样式 --before 形状 --collapsed       # reorder; start collapsed (--expanded: start open)
```

Controls in no Section keep the order the code declares them in, so only controls in a Section can be ordered. A Section is made by putting a control in it and goes away with its last control. A Subject's own label is declared in the source with its key, so `label` takes controls only: given a Subject, it checks the label (English, within its width) and says where to write it. `--json` gives each result as an object.

Every change is checked against the limits: one that would leave a Section with more than 12 controls or a Subject with more than 8 Sections is refused with one line saying why, and nothing is written. A file already past a limit by hand can still be emptied out. `list` marks what is at a limit or past it, on the Subject line (`(8 Sections: full)`, `(9 Sections: over the limit of 8)`) and the Section line (`(12 controls: full)`), and shows `collapsed` after a Section that starts collapsed; `--json` has `capacity` (`"full"`, `"over"` or null) on each Subject and Section.

`mallestudio copy` makes a Subject with the same controls:

```sh
mallestudio copy hero heroHover --label "Hero hover"
# copied hero to heroHover "Hero hover" (src/App.tsx:14)
# in code: heroHover
```

It declares the new key right after the original's declaration, in the same component or scope, with the same config (the same text: a config kept in a constant is named, so both declare the same controls) and options with the new `id`. Its Subject file starts as a copy of the original's, values, defaults, declaration, Sections, labels and hints; from then on its values are its own.

### Archiving

An archived Subject's values apply as always, but the workbench's sidebar leaves it out: it has no button in the initials bar and its controls are not shown. It is `"archived": true` under `structure` in its file, so it is kept with the values in git, and nothing else changes: restoring puts it back where it was, with the values it has.

```sh
mallestudio archive card            # card "Card" archived
mallestudio restore card            # card "Card" restored
mallestudio archive card hero       # several at once; --json reports each
```

`list` still lists an archived Subject, with `archived` after its label (`card "Card" archived`; `--json` has `archived` on each Subject), and `get` and `set` work on it as on any other; a running page follows at once.

Archiving and restoring are these commands only, like every other structure change ([ADR 0003](adr/0003-structure-is-data-not-code.md)): the sidebar has no archive or restore button. The initials bar counts only Subjects that are not archived, so with one left it is hidden as for a lone Subject; with every Subject archived the sidebar shows no Subject controls. If the page has a timeline dock, its visibility toggle remains available. Undo (Cmd+Z) does not take an archive back. The floating panel of a page opened directly shows every Subject, archived or not.

### Saving

Save can write a changed Seed and tuning that differs from both effective and declared defaults. Finish pending generation on the development page first. The CLI and [Save changes](#save-changes) button use the same writer.

A changed rule map is separately eligible, even with no value edits. Save updates the Seed’s `rules` in shared source, preserving `derive`. Saving an empty override over existing rules removes them. After a successful rule edit the selected Work follows source again. An override identical to the mirrored source map needs no rule edit. Use `mallestudio variants ink clear` for Ink to remove that override.

Check the `<subject>.<seedKey>.rules` report entry. Save refuses unsafe source edits and conflicting effective rules in another Work with the same Subject. Inspect both Works before deciding whether they should share rules. Other eligible edits can succeed independently.

```sh
mallestudio save card               # eligible changes in card
mallestudio save card hero          # several Subjects
mallestudio save --all              # every Subject with a file; --json reports each
```

```
card "Card": saved 3 of 4 values (src/Card.tsx)
  card.size 40 → 70
  card.accent "#ff0000" → "var(--brand)" (a color token reference is a color only in the explicit form, so it became { type: 'color' })
  card.padLeft 16 → 30
  not saved: card.shadow "#000000" → "#444444": the value comes from SHADOW, which is exported; not changed
error: 1 value was not saved; its default stays as it was (see "not saved" above)
```

Each eligible value is written where the Subject's code declares it (found by the Subject key, the declaring call's `id`), with the rules of [What is written](#what-is-written): for a value edit only the default's literal changes and the rest of the file stays as it was. Every control type is saved: a pair's two values go into its `of` and its lock's state into `lock` (`'locked'` or `'unlocked'`), written together or not at all, so a pair never starts locked with two different defaults; a color token reference becomes `{ type: 'color', default: 'var(--brand)' }`, since as a bare string it would be text; a Transition is rewritten in place or, when its mode changed, as a whole. Then the Subject file's `defaults` take the written values (and `declared` a pair's new starting lock state), so the file says what the source declares; its `values` do not change.

A value whose declaration can't be written is never skipped silently: it gets a `not saved:` line saying why, its default stays as it was in the source and in the file, and the command exits 1 after writing the rest (see [What is not written](#what-is-not-written)). The usual reasons are a config built by a function, a value read from a name other code also reads, one known only when the code runs (a parameter), an uploaded image, and a default the code changed since the page last wrote the file (open the page once, then save again). `--json` gives each Subject as `{ subject, label, files, saved, notSaved }`, every entry with its `path`, `from` and `to`, and a `reason` for what was not saved.

A running page follows: the source change arrives as a hot update (React) or a reload (a module that accepts no hot update, a site served by `mallestudio serve`), and keeps its current values. Ungoverned controls move their targets to the saved values. Generated controls keep their Seed defaults as the targets for Detent and Reset. When the page is not running, the next load reads the same. Saving is not a step of undo.

## Save changes

**Save changes** writes the values you tuned into the source file that declares the panel or timeline. It is the sidebar's entry to [saving](#saving), in the workbench and in the floating panel alike, and saves the Subject shown, as `mallestudio save <subject>` does: the same writer, the same rules, every control type. A web page is not allowed to change files on your computer, so the button needs a small helper that runs alongside your dev server. You add one line to your project once; after that the helper starts and stops with your dev server, and the button is there whenever Dialstudio is. (`mallestudio save` writes the files itself and needs no helper.)

Saving is on by default. Without the helper, or with saving turned off, the panel offers **Copy prompt**, which copies the values with an instruction for an AI agent to apply. When no helper is connected, the copied prompt ends with a short paragraph asking the agent to add the helper line for your setup, unless saving was turned off on purpose.

### Setup

Add the line for your setup, then restart the dev server.

**Vite**, and frameworks that use Vite through `vite.config`: TanStack Start and React Router.

```ts
// vite.config.ts
import { defineConfig } from "vite";
import { dialkit } from "mallestudio/vite";

export default defineConfig({
  plugins: [dialkit()],
});
```

Keep your framework's own plugins in the list; `dialkit()` can go anywhere in it. It needs Vite 5.4.12 or later on 5.x, 6.0.9 or later on 6.x, or Vite 7 or 8. On older versions the helper turns itself off and prints one warning; see [Security](#security).

**Nuxt** and **Astro** take Vite plugins under `vite` in their own config:

```ts
// nuxt.config.ts
import { dialkit } from "mallestudio/vite";

export default defineNuxtConfig({
  vite: { plugins: [dialkit()] },
});
```

```js
// astro.config.mjs
import { defineConfig } from "astro/config";
import { dialkit } from "mallestudio/vite";

export default defineConfig({
  vite: { plugins: [dialkit()] },
});
```

**Next.js** 15 and 16, App Router or Pages Router, with Turbopack or webpack. Wrap the config you export:

```ts
// next.config.ts
import type { NextConfig } from "next";
import { withDialKit } from "mallestudio/next";

const nextConfig: NextConfig = {
  // your config
};

export default withDialKit(nextConfig);
```

In a CommonJS `next.config.js`, use `const { withDialKit } = require("mallestudio/next")` and `module.exports = withDialKit(nextConfig)`. `withDialKit` also accepts a config function. The helper starts only with `next dev`; `next build` and `next start` get your config unchanged.

**webpack** 5 and **Rspack**:

```js
// webpack.config.js or rspack.config.js
import { dialkit } from "mallestudio/webpack";

export default {
  // ...
  plugins: [dialkit()],
};
```

The helper starts when the compiler watches in development mode, and stops with it. `rspack dev` and `rspack serve` use development mode unless your config sets another. `webpack serve` uses production mode unless the config says otherwise, so set `mode: "development"` in your webpack config; without it the helper does not start, and the terminal says so. A production build, or a build that doesn't watch, gets nothing.

`withDialKit` also starts the [workbench's dev proxy](#the-workbench-with-nextjs-and-without-a-bundler), whatever `save` says. `withDialKit(nextConfig, options)` and `dialkit(options)` from `mallestudio/webpack` also accept `root`, the folder the helper may write under (default: the folder `next dev` runs in, or the compiler's `context`), and `port`, a fixed port for the helper on `127.0.0.1` (default: the port the project used last, or a free one).

**Anything else**: the `mallestudio` command is a fallback for setups without a plugin, and it works only in some of them. Put it in front of your dev command, in the `dev` script of `package.json`. If the script was `"dev": "my-dev-server --port 8080"`, it becomes:

```json
"dev": "mallestudio -- my-dev-server --port 8080"
```

The helper starts first, runs your command, and stops when it exits. It hands the page its address only through the `DIALKIT_WRITER` environment variable of your dev command. The page finds it only if your bundler makes `process.env.DIALKIT_WRITER` available to browser code, or if the page sets `globalThis.DIALKIT_WRITER` to that value itself. Vite doesn't pass it, and webpack and Rspack don't without a plugin, so use their plugins above. If the page can't see the variable, there is no **Save changes** button and the panel offers Copy prompt only.

### Check that it works

Start the dev server. The terminal prints one line from Dialstudio:

- `[mallestudio] Save changes is on: …` followed by where it saves. The panel shows **Save changes**.
- `[mallestudio] Save changes is off (<why>); the panel offers Copy prompt only.` The reason names what turned it off: the option as your setup spells it, such as `dialkit({ save: false })` or `--no-save`; `DIALKIT_SAVE=0`; with Vite, a version that is too old or `legacy.skipWebSocketTokenCheck`; with webpack or Rspack, `the compiler's mode is not "development"`; or `could not start the source writer` followed by the error.

No line at all means the helper line is not in the config that is running. After each save the terminal prints `[mallestudio] saved 2 values to src/App.tsx`, followed by anything it skipped and why.

### Turn it off

Pass `save: false` to turn saving off for everyone who uses the project:

| Setup | Off |
| --- | --- |
| Vite, Nuxt, Astro | `dialkit({ save: false })` |
| Next.js | `withDialKit(nextConfig, { save: false })` |
| webpack, Rspack | `dialkit({ save: false })` |
| `mallestudio` command | `mallestudio --no-save -- <dev command>` |

To turn it off only for yourself, without changing shared config, set `DIALKIT_SAVE` to `0`, `false`, or `off` when you start the dev server, for example `DIALKIT_SAVE=0 npm run dev`. The variable wins over the option. Off means no helper runs at all, and the panel shows Copy prompt only.

### Remove it

When you remove Dialstudio, remove the helper too: delete `dialkit()` or `withDialKit(…)` and its import from your config (for Next.js, export `nextConfig` directly again), or take `mallestudio --` out of your dev script. Nothing else was added to your project.

### Toolbar

With the helper, the panel toolbar shows a wide **Save changes** button and an icon-only **Copy prompt** button. On a page with replay only, the title bar also has a **↺ Replay** button, in the workbench's sidebar and in the floating panel alike; it calls the page's replay callback, whichever Subject is shown. The timeline dock keeps its version menu and shows both as icons. Without the helper, the panel shows a single **Copy prompt** button.

| Save reads | Meaning |
| --- | --- |
| **Save changes** | Ready to write changed rules, the changed Seed or eligible tuning |
| **Save changes**, dimmed | No changes are eligible for Save. Generated values can differ from source. |
| **Saving…** | The values are being written; it shows for a moment even when the write is instant |
| **Saved** | Every changed value was written |
| **Saved 3 of 4** | Some values were written and the rest couldn't be |
| **Couldn't save** | Nothing was written |

Save writes the values of the selected version. When it can't write some or all values, a prompt for exactly those values is copied automatically and the Copy icon shows a check. If the browser blocks that automatic copy, the Copy icon is highlighted for up to ten seconds, its tooltip says what it will copy, and one click copies it. Save's tooltip, the browser console, and the terminal give the reason for each value that wasn't written. The Save button disappears if the dev server stops; restart it and reload the page.

### Finding the declaration

Save changes looks for the call that declares the panel or timeline, such as `useDialKit`, `createDialKit`, `new DialKitController`, or `useDialTimeline`, by that function's name and the panel's name, or by a literal `id` option when there is one. With Vite it looks in the files the page has loaded; the other helpers search the project folder. It never writes outside the project (with Vite, the workspace that contains it) or inside `node_modules`, hidden folders, or build output. The name and `id` must be readable without running your code: string literals, or constants that hold them.

If two declarations share a name and can't be told apart by their defaults, nothing is written, and the reason asks you to give one of them a unique `id`. Before writing, Save checks that the file still matches what the page loaded. A value you edited in the file since then is not overwritten.

Save can write these file types: `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`, `.mts`, `.cts`, `.svelte`, `.vue`, and inline `<script>` blocks in `.html`. It can't write `.astro`, `.md`, `.mdx`, or other template files. To save a panel declared in one of those, move its config into a script or component file.

### What is written

Save changes edits [eligible values and rule maps](#saving) where they are declared. Generated defaults alone leave source unchanged.

| In source | Save changes |
| --- | --- |
| A literal at the call site | Changes the literal |
| A Seed with a changed rule map | Adds, updates or removes `rules` while preserving `derive` |
| A config in a `const`, including `satisfies DialConfig` | Edits that object |
| A config imported from another file | Follows relative imports and aliases such as `@/…`, and edits the object there. Vite resolves aliases through its own `resolve.alias`; the other helpers through `paths` and `baseUrl` in the project's `tsconfig.json` or `jsconfig.json` |
| A constant used only for this value and not exported | Changes the constant where it is defined |
| A constant that is exported, imported, or read anywhere else | Never replaces the name. For a number it writes the difference beside it, such as `at: INTRO_END + 0.2`; an existing `+ 0.3` or `- 0.1` is adjusted, and setting the value back restores plain `INTRO_END`. Any other value is not saved and goes to Copy prompt |
| A number computed with a name, such as `BASE * 2` | Keeps the expression and writes the difference, such as `BASE * 2 + 1` |
| Any other expression, such as a ternary or a template string | Replaces it with a literal, unless that would remove a name other code reads; then the value goes to Copy prompt |
| A value supplied by a spread | Edits the spread object when only this config reads it; otherwise adds an explicit key after the spread |
| A key the source leaves out | Adds it, such as a select's `default` or a step's `transition` in a timeline. The key stays even if you later set the value back |
| A [pair](#pairs) | Each value in its `of` (the number, or a tuple's first element) and the lock's state in `lock`, `'locked'` or `'unlocked'`. A pair's lock and values are written together or not at all: one that can't be written keeps the others back, each saying why |
| A color set to a [token](#color-tokens), declared as a bare string | Becomes `{ type: 'color', default: 'var(--brand)' }`: a bare `'var(--brand)'` would be a text control |

A config object used by several declarations is edited once, which changes all of them. Bare numbers stay bare, such as `scale: 1.2`, so after a save their inferred slider range centres on the saved value.

### What is not written

These always go to Copy prompt instead (and `mallestudio save` lists each with why):

- Uploaded images (`data:` URLs).
- Configs built by code rather than written as an object, such as one returned by a function, passed in as a parameter, or imported from a package.
- Values that can't be worked out without running your code, such as one computed from a function parameter.
- Values other than numbers that come from a shared constant, such as a colour constant that other code also reads.
- Transitions and other control objects held in a constant that other code or another Dialstudio value also uses: neither a field inside them nor a change of their shape is written.
- Folders, clips, or steps that come from a spread Save can't follow, or that another Dialstudio config also uses.
- Action buttons, which hold no value.
- Panels declared in file types Save can't write.

### After saving

Saved values become the declared defaults in your code and are written into the selected version, so it shows no unsaved edits. Other versions keep their values: select one and save again to switch to it. The Subject file's `defaults` reflect the saved values. For controls governed by a Seed, `resetValues()`, the dots and Reset still use the generated defaults.

React applies the edit as a hot update and keeps the panel's values. Plain JavaScript pages reload instead. Keep the Subject files to retain tuning over generated defaults. Without those files, the page generates values from source rules and the declared Seed.

Known limits:


### Security

- **Only your computer.** The Vite helper accepts saves only from this computer. The other helpers listen on `127.0.0.1` and accept only pages opened at a loopback address, such as `localhost`, `127.0.0.1`, or `[::1]`, that carry a key the helper gave them. A website you visit can't use them.
- **Only in development.** The helper runs with the dev server and nowhere else. Production builds contain nothing of it.
- **Only your source files.** It reads and writes source files inside the project (with Vite, the workspace that contains it) and refuses any other path.
- **Vite version.** Vite before 5.4.12 on 5.x, and before 6.0.9 on 6.x, lets any website you visit talk to the dev server's socket. On those versions the helper turns itself off and prints one warning, and it does the same when `legacy.skipWebSocketTokenCheck` is set or the server has no socket token. Update Vite to use Save changes.
- **Other devices.** When you expose a Vite dev server with `--host`, other machines on the network can open the page, but they can't save. To let them, on a network you trust, use `dialkit({ allowRemote: true })`. This option exists only for Vite.

### Troubleshooting

No **Save changes** button, only Copy prompt:

- **The helper line is missing.** Check the terminal when the dev server starts. No `[mallestudio]` line means the config that is running doesn't include it, or the dev server wasn't restarted after you added it.
- **Saving is turned off.** The terminal says `Save changes is off` and why. Look for `save: false` in the config, `--no-save` in the dev script, or `DIALKIT_SAVE` in your environment.
- **Vite is too old.** The terminal prints a warning with the version it needs. Update Vite.
- **The page isn't on localhost.** With Next.js, webpack, Rspack, or the `mallestudio` command, Save appears only on pages opened at `localhost`, `127.0.0.1`, or `[::1]`, not at a network address. With Vite, a page opened from another device shows Save, but saving is refused unless you set `allowRemote`.
- **webpack or Rspack isn't in development mode.** The helper starts only for a watching compiler in development mode; otherwise the terminal says `Save changes is off (the compiler's mode is not "development")`. `webpack serve` needs `mode: "development"` in the config.
- **The `mallestudio` command can't reach the page.** Your bundler doesn't pass `process.env.DIALKIT_WRITER` to browser code. Use the plugin for your setup if there is one.
- **Dialstudio is loaded from outside your project with Vite**, such as from a CDN or only from another package. Import the helper's client yourself in a client entry: `import "virtual:dialkit/source-writer";`. It builds to an empty module in production.

Save is there but reads **Couldn't save** or **Saved 3 of 4**: hover it, or check the terminal, for the reason. The usual ones are a file type Save can't write, two panels with the same name (add an `id`), or a file edited since the page loaded it (reload and save again).

## Migrating from DialKit

`mallestudio migrate` moves a project that uses DialKit to Dialstudio. It reads the panels from the running page, not from the code, so it sees configs built at run time and the values tuned in the browser.

1. Run `npx mallestudio migrate --export-script`, paste the script it prints into the console of the DialKit page that shows the panels, and keep the `dialkit-export.json` it saves. It holds each panel's controls and the values this browser kept in its storage. Run it on every page with panels; the command takes several files and merges them by panel id.
2. Run `npx mallestudio migrate dialkit-export.json` in the project. It writes the plan, `dialstudio/migrate-plan.json`, and says what needs deciding. For each panel the plan lists its Subjects (key and English label) and, for each DialKit path, the control it becomes: Subject, key, Section and label, with the full DialKit label kept as the hint when it is over the [limit](#label-limits). Folders become Sections. A Section over 12 controls, or a Subject over 8 Sections, is split by meaning, never by order: by the element the code applies the values to (`<Robot x={v.x}>`, an element by its `ref`, or `ball.style.left = …`), else by the start the labels or Section names share (`顶灯 亮度`; `真手位置`, `真手光照`), else by the first word the English keys share (`techX`). The code's element wins whenever it groups anything; otherwise whichever of the others groups the most, and what is still too much is tried with the rest. Each new Subject or Section gets its reason under `reasons` in the plan, keyed by Subject key or `subject/Section`. A Subject named from the code or the keys gets an English key and label (`stageRobot`, "Robot"); one named only by Chinese Section names is numbered (`hands2`) and its label is left to give. Controls nothing tells apart, and one thing with more controls than a Section holds (or more Sections than a Subject holds), get `"section": "?"` or `"subject": "?"` (undecided): the run lists them, and nothing is written until each one is given a Subject and Section in the plan. A control new to an edited plan whose proposed Subject is no longer in it is undecided too. Keys come from the English key the code writes beside each label, in a spec a config is built from (`light: ['灯光', { power: ['亮度', 0.5, 0, 1] }]` gives `灯光.亮度` the key `lightPower`; the spec may be in a file that does not mention DialKit), else from the names the code reads values by, else from the DialKit key. A play or replay button becomes `{ "replay": true }`; a button given a playback key or label in the plan (`replay`, `播放`), which the page would refuse, is listed until it is made `{ "replay": true }` or renamed. A pad becomes `{ "drop": "…" }`, which is left out and reported. Edit the plan and run again: each run keeps the decisions already made. When nothing is left to decide, the run lists the files `--write` would change and what it would leave to do by hand, and writes nothing but the plan.
3. Run `npx mallestudio migrate dialkit-export.json --write` when nothing is left to decide. It writes one Subject file per Subject, with its values, Sections, labels and hints. Where it can follow the code, it changes it: imports move to `mallestudio`, the config becomes flat with the plan's keys, the label and `id` are set, `persist` goes, reads follow the new keys, the replay button's action becomes `usePlaybarReplay` (the ↺ in the title bar), and `theme` and `versions` go from `<DialRoot>` and `createDialRoot({ … })` (`DialKit.createDialRoot` on a page without a bundler) (Dialstudio is dark only and keeps no versions). It refuses a Subject whose file already exists.
   - Reads are followed under another name (`const dials = v`, `const shape = v.外形`) and when the values are taken apart (`const { 外形: shape, 显示 } = v`).
   - In `next.config` and `vite.config`, the report gives the file, line, target and suggested change for each DialKit alias it recognizes. It follows the exported config to Next's `turbopack.resolveAlias` or Vite's `resolve.alias` (object or `find`/`replacement` array). Review the targets in the report before running with `--write`. A local file may contain project logic as well as a stand-in for DialKit.
   - `--write` can remove a simple alias to a file inside the project if Dialstudio exports the corresponding entry, the mapping is unambiguous and no remaining import needs it. It leaves the target file, other aliases and the condition selecting a table in place. Let the new imports resolve to `mallestudio` and `mallestudio/styles.css` directly. Dialstudio's production build already omits the panel and its styles and reads current values from the Subject files.
   - Values handed on whole with `useDialKit` (to a component, a function, or returned from a hook) keep the nested shape DialKit gave them: the call is wrapped in a function the command writes into the file, such as `lensShape(useDialKit(…))`, so the code that takes them reads them as before. The report names it. To read the new keys there instead, change that code and remove the function.
   - A page without a bundler that loads a DialKit build kept in the project (`<script src="vendor/dialkit/browser.global.js">` and its stylesheet) gets Dialstudio's build in a `mallestudio` folder beside it, and its tags point there. The panels in the page's own scripts are migrated like any other. The build is only swapped when every panel the page declares has been migrated, since Dialstudio takes only flat configs.

The command then lists what is left to do by hand, one line each, with the file and line and what to change. That covers:

- a panel split into several Subjects;
- a config built at run time, with the function that builds it and the flat config it should build;
- a config read outside the call or exported;
- a panel not on the exported page;
- one call that declares a panel per id built at run time (`` id: `state-${id}` ``), matched to the panels exported from it, with the Subject key each id becomes (a read of `` `dialkit:state-${id}` `` is matched to them too);
- values handed on whole from `createDialKit`;
- a page whose DialKit build stays until its panels are migrated, and a copy of DialKit no page loads any more;
- aliases in shared objects, plugin inputs, spreads and assignments in Next's webpack hook, as well as computed targets, custom resolvers, exact regular expressions and possible conflicts. A plugin can change the configuration it receives. Check which mapping wins for `mallestudio` before removing the old alias. Keep project imports such as a feature flag on their original path.
- imports still using DialKit, including paths built at run time and stylesheet imports. Install Dialstudio alongside DialKit until those imports have moved. For example, change `@import 'dialkit/styles.css'` to `@import 'mallestudio/styles.css'` before dropping the old alias and dependency.
- code that reads DialKit's `dialkit:` localStorage, with the Subject file that now holds the values and their new keys;
- code or stylesheets that reach into DialKit's panel by its classes (`.dialkit-root`, `querySelector('.dialkit-color-popover')`): in the workbench the controls are in its sidebar, outside the page's document, so they find nothing there;
- other code that names `dialkit`;
- a symbolic link to a file or folder outside the project that uses DialKit. The command checks for panel declarations but never edits the linked files. An exported panel declared only there gets no plan or Subject. An external stylesheet is identified by name only. Check its imports before removing aliases or uninstalling DialKit.
- the `mallestudio` dependency and the bundler setup (`withDialKit` or the Vite plugin);
- stored values for panels that were not exported.

### Check a migrated page

Start the dev server in a disposable copy of the project. Leave the original untouched. Replace `http://localhost:3001/__dialstudio` below with the Workbench address the server prints.

The page defines its own switches. For example, `dials` might show the controls and `live` might enable live rendering. Percent-encode the full path and query `/?dials&live` as one `page` value. A raw `&` would leave `live` on the workbench and send only `/?dials` to the stage.

```text
http://localhost:3001/__dialstudio?page=%2F%3Fdials%26live
```

**Control reach.** Run `check-reach` from a checkout of this repository with Playwright installed. It checks that controls appear within two clicks (choose a Subject, then open a Section) and that each Section fits the sidebar without internal scrolling. It can pass while the stage plays pre-rendered frames.

```bash
node scripts/check-reach.mjs "http://localhost:3001/__dialstudio?page=%2F%3Fdials%26live" --viewport 1280x800
```

Open the same URL in a browser. Pick a visibility toggle such as `card.visible`, substituting your own Subject and control keys.

1. **Live rendering.** With the card visible, pause any animation and note the toggle's current value. Switch it off and confirm the card disappears on the same frame without a reload.
2. **File sync.** Check that `values.visible` in the copy's `dialstudio/works/default/card.json` changes from `true` to `false` automatically. If only the file changes, check the stage URL for the page's live rendering switch.
3. **Restore.** Even if a check fails, return the toggle to its recorded value. Confirm the file value and the picture at the same frame both match their starting state. Never use **Save changes** or `mallestudio save` during this check. They make current values the defaults.

## Agent Skill

The package ships a Skill for coding agents in `skills/mallestudio/` (issue #25). Its files are Markdown:

- `SKILL.md`: the frontmatter (`name`, and the `description` an agent matches requests against), then the Workbench layout contract, the Variants exploration workflow, the steps for adding a control (look, tidy, choose, name, add, wire), the table of which control serves which need, the grouping rules with the recommended Section words, the tidy check (what to reorganize without asking, what to ask about first), the naming rules, and when to save.
- `commands.md`: the command line cheat sheet, which `SKILL.md` points to.
- `install.md`: Studio and Stage examples and what to do when the user says 装上 mallestudio: run [`mallestudio init`](#setting-a-project-up), fix what a failed step names, start the dev server and hand over the workbench address (issue #26).

The label limits and Section capacities it quotes are `LABEL_LIMITS` (`src/label-limits.ts`) and `MAX_CONTROLS_PER_SECTION` / `MAX_SECTIONS_PER_SUBJECT` (`src/cli/rules.ts`); `scripts/test-cli-skill.mjs` fails when they drift apart.

```sh
npx mallestudio install-skill
npx mallestudio install-skill --project [<dir>]
```

The global command copies the package Skill to `~/.agents/skills/mallestudio` and `~/.claude/skills/mallestudio` (or under `CLAUDE_CONFIG_DIR`). An existing `~/.codex` or `CODEX_HOME` gets its own copy under `skills/mallestudio` and an `AGENTS.md` pointer to it. An existing `~/.pi/agent` or `PI_CODING_AGENT_DIR` gets a pointer to the shared copy. The installer checks every destination for conflicting skills before writing.

`--project` limits installation to the given directory or the current directory. Like `init`, it copies the packaged files to `.agents/skills/mallestudio/` and `.claude/skills/mallestudio/` and maintains a relative pointer between `<!-- mallestudio:begin -->` and `<!-- mallestudio:end -->` in the project's `AGENTS.md`. Copies remain readable without access to the original package or a global directory. Claude Code needs its native project path for discovery. Commit both copies and the pointer together for discovery in fresh checkouts. Ignoring the copies requires each developer to reinstall it. Neither command changes Git settings. Rerun after upgrades to refresh the copy. Use `init --no-skill` to leave agent files alone.

If you installed the Skill before the package rename, check for a second copy in `~/.claude/skills/dialstudio` and notes between `<!-- dialstudio:begin -->` and `<!-- dialstudio:end -->` in the agent files above. After confirming they belong to this fork and saving any local edits, remove those old entries so agents follow one set of commands. The new installer leaves them untouched.

### Evaluating the Skill

The user reviewed and approved all 48 cases in `eval/skill/cases.json`, including 18 hard cases, and froze the set as **v1** (#29). Each case pairs a rewritten or synthetic request with a fixture and an expected answer. The checker test and the runner verify the full set's count and SHA-256 before use.

`npm run eval:skill` gives each case to a fresh agent that has only the Skill, installed by `install-skill` into a temporary HOME, and checks the result against the answer. It prints a result per case, then a summary with the cost. The agent signs in with `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN`. The checker itself runs in `npm test` without an agent (`scripts/test-skill-eval-check.mjs`). See the [Skill eval guide](../eval/skill/README.md) for the case format, how to verify v1 and how the agent runs.

## Workbench diagnostics

```sh
npx mallestudio doctor [--root <dir>] [--json] [--url <workbenchUrl>]
```

Run from the project directory or pass its path. Doctor reads files without executing project code or starting a server. JSON contains `root`, `ok` and `findings`. Each finding has an `id`, `status` (`pass`, `warn`, `error`), `file`, one-based `line` and `message`. File-wide checks use line 1. An error exits 1. Warnings alone exit 0.

- Missing or stale project Skills or a broken managed entry in `AGENTS.md` require attention. Run `mallestudio install-skill --project` in the target directory. Optional user installations produce warnings and can be refreshed with `mallestudio install-skill`.
- Run `mallestudio init` for missing wiring or data. Check the exported Vite plugins, Next.js wrapper or plain HTML script and stylesheet. Doctor recognizes static declarations and may require manual inspection of dynamic configs. Replace old package imports while retaining `dialstudio/`.
- Remove inline roots used as sidebars, private frame checks, hidden toolbar rules and palette overrides. Use [Workbench detection](#workbench-detection). Review localStorage use for conflicting tuning data. Multiple Subjects can belong to one Work. Only add [a Studio manifest](#studio-manifest) when comparing independent Works.
- Supply the printed Workbench URL to check HTTP 200 for the host and its JavaScript bundle. Without it, connectivity remains unchecked even if init ran earlier. A static pass cannot establish that the server is running.

### Direct entry experiment

In Chrome at 390 × 844 CSS pixels, a disposable plain HTML site registered one Subject and placed a Menu button at the top left. After first paint, we tried two links to the Workbench and compared them with console guidance. We measured the button’s movement and used `elementFromPoint(30, 12)` to check which element would receive a click.

| Guidance | Button movement | CLS | Click target |
| --- | ---: | ---: | --- |
| Console link | 0 px | 0 | Menu button |
| In-flow bar, 24 px high | 24 px | 0.00162 | Workbench link |
| Fixed bar, 24 px high | 0 px | 0 | Workbench link |

The fixed bar covered the button. A separate `location.replace` prototype changed the URL from `/` to `/__dialstudio` and moved the app from the top document into one Stage frame. That breaks direct-page selectors and restarts the app.

The dev bridge therefore logs the Workbench link once on the first Subject publication at the top-level base path. It inserts no DOM and ships in no production bundle. A project that wants automatic opening can opt into the Workbench URL in its dev launcher. The library leaves direct navigation intact.

## Setting a project up

**Upgrading a local fork installation.** Replace the old package dependency with `mallestudio` and update package imports in both the app and bundler config before running `init`. Keep the `dialstudio/` data directory and `/__dialstudio` route. For plain HTML, `init` updates the local script and stylesheet URLs generated by the previous installer. Check any custom paths yourself.

`mallestudio init [<dir>]` (issue #26) sets up a Vite, Next.js or bundler-free project in one command and checks the workbench opens. Run it from the project's root folder:

```sh
npx mallestudio init
# project: Vite (React), npm
# ✓ install   npm install mallestudio motion
# ✓ wire      added dialkit() to the plugins in vite.config.ts
# ✓ folder    created dialstudio/works/default/ for the Subject files
# ✓ skill     project Skill .agents/skills/mallestudio/, .claude/skills/mallestudio/ and AGENTS.md installed
# ✓ workbench http://localhost:51234/__dialstudio opens
# done: start it with `npm run dev` and open the printed Workbench URL ending in /__dialstudio (avoid the bare /)
```

| Step | Vite | Next.js | No bundler |
| --- | --- | --- | --- |
| detect | `vite` in `package.json`, or a `vite.config.*` | `next` in `package.json` | an `index.html`, neither of the others |
| install | the package, and `motion` when `react` is a dependency, with the package manager its lock file names (npm, pnpm, yarn, bun); skipped when `package.json` lists them | same | the vanilla browser build and its styles copied into `vendor/mallestudio/`; no `package.json` needed |
| wire | `dialkit()` from `mallestudio/vite` added to the config's `plugins` (a `vite.config.mjs` is created when there is none) | the exported config wrapped in `withDialKit(…)` from `mallestudio/next` (a `next.config.mjs` is created when there is none) | `<link>` and `<script>` for `vendor/mallestudio/` in `index.html`'s `<head>` |
| folder | `dialstudio/works/default/` | same | same |
| skill | project Skill and marked entry in `AGENTS.md` unless `--no-skill` | same | same |
| workbench | the dev server started on a free port, the workbench page, its script and the page fetched through it, the server stopped | same, with `next dev` | same, with `mallestudio serve` |

Each line says what the step did (`✓`) or that it was already done (`-`), so running init again changes nothing; when nothing needed doing it prints `already set up: nothing changed`. A project that depends on `dialkit` is refused: move it with [`mallestudio migrate`](#migrating-from-dialkit). So is one built with another bundler (webpack, Rspack, Parcel, Create React App, Astro and others): add its plugin by hand ([setup](#setup)). When a step cannot be done, init stops there with `error: init stopped at <step>: <reason>` and exit code 1: a failed install shows the package manager's last output, a config it cannot read names the edit to make by hand, a dev server that fails shows its last output. The steps before stay done; fix the cause and run init again.

`--package <spec>` installs `<spec>` instead of `mallestudio` from npm: a version, a folder or a `.tgz` from `npm pack`. `--no-start` skips the workbench step.

## Panel state

`defaultOpen` on the root supplies the initial state. A panel's `defaultCollapsed` overrides it when specified. Use `setOpen` for later changes.

For code that only has a panel ID:

```ts
import { DialStore } from "mallestudio";

DialStore.setPanelOpen("card", true);
DialStore.togglePanelOpen("card");
DialStore.getPanelOpen("card");
```

`Folder` also accepts controlled `open` and `onOpenChange`, or an initial `defaultOpen`. Inline roots fill their container, ignore `position`, and disable collapse-to-icon interaction.

## Keyboard

| Control | Keys |
| --- | --- |
| Panel or folder | Enter or Space toggles the focused header |
| Slider | Arrows adjust one step; Shift + Arrow or Page Up/Down adjusts ten; Home/End goes to the bounds |
| Numeric editor | Enter opens it from a slider; Enter commits, Escape cancels, Tab commits and advances |
| Select or preset menu | Enter, Space, or Up/Down opens; arrows, Home/End, and typing navigate; Enter/Space selects; Escape closes |
| Toggle (checkbox) | Space toggles the focused checkbox; a click anywhere on its row toggles too |
| Segmented control | Arrows select a segment; Home/End selects the first/last |
| Color picker | Tab moves between controls; arrows adjust the focused control; Escape closes |
| Image picker | Arrows move through images; Enter/Space selects; Escape closes |
| Bézier handles | Arrows move by 0.01; Shift + Arrow by 0.1; Escape cancels a drag |
| Timeline playhead | Left/Right moves by 1 ms; Shift + Left/Right by 0.1 s; Home/End goes to the start/end. A zoomed view follows it |
| Timeline clip | Enter or Space opens its editor, or expands a clip with property tracks; Escape closes the editor and returns focus to the clip |
| Timeline resize handle | Up/Down resizes the dock by 20 px, up to the height of its content |

Menus return focus to their trigger on selection or Escape. Tab and Shift + Tab resume the owning panel's tab order.

### Assigned shortcuts

Shortcuts are keyed by control key:

```ts
const shortcuts = {
  radius: { key: "r", mode: "fine" },
  shadowBlur: { key: "b", modifier: "alt", interaction: "drag" },
  visible: { key: "v" },
};
```

| Option | Values | Default |
| --- | --- | --- |
| `key` | A trigger key; optional for `scroll-only` | — |
| `modifier` | `"alt"`, `"shift"`, `"meta"` | None |
| `interaction` | `"scroll"`, `"drag"`, `"move"`, `"scroll-only"` | `"scroll"` |
| `mode` | `"fine"`, `"normal"`, `"coarse"` | `"normal"` |

For sliders, hold the key and scroll, drag horizontally, or move the pointer according to `interaction`. `scroll-only` needs no key. Arrow keys also adjust a slider while its assigned key is held. Toggles flip on the assigned key press.

`normal` uses the slider's step. `fine` uses 1% of its range and `coarse` uses 10%, never less than the step. Shortcut badges show the assigned key and interaction. A shortcut fires only with exactly its declared modifier, so Ctrl+K doesn't trigger a plain `k` shortcut. Shortcuts are disabled while typing in a field, and a focused button or keyboard-operated control keeps the keys it acts on (Enter, Space, Tab, Escape, arrows, Home, End, Page Up, Page Down). If two controls use the same key and modifier, the first registered wins and a warning is logged.

## Custom layouts

Adapters export individual controls, including `Slider`, `Toggle`, `TextControl`, `SelectControl`, `ColorControl`, `ImageControl`, `TransitionControl`, `Folder`, and `ButtonGroup`. `ControlRenderer` renders a control metadata tree. Keep custom controls inside an element with `class="dialkit-root"`. The panel is dark only (docs/adr/0005-dark-only.md).

The interface font, Chakra Petch (400, 500, 600), is loaded from Google Fonts for now: the workbench's host page links it, and a React page adds the link once when a `DialRoot` or `DialTimeline` mounts. Vanilla adds nothing, so plain HTML still runs offline, and falls back to `system-ui`; so does a custom layout with neither component. To use the font there, link `https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;500;600&display=swap` in the page.

In vanilla, each control takes a host element and props:

```js
import { mountSlider } from "mallestudio/vanilla";
import "mallestudio/vanilla/styles.css";

const host = document.querySelector(".dialkit-root");
const props = { label: "Radius", value: 24, min: 0, max: 64, step: 1, onChange };
const slider = mountSlider(host, props);

function onChange(value) {
  props.value = value;
  slider.update(props);
}

// When removing the control: slider.destroy();
```

The matching component name (`Slider` here) aliases the mount function in vanilla. For global assigned shortcuts in a custom vanilla layout without a root, mount `mountShortcutListener()` and destroy it with the layout.

## Types

Types are exported from the same entry as the adapter. TypeScript infers values from inline configs; use `satisfies` to preserve types for a separate config:

```ts
import type { DialConfig, ResolvedValues } from "mallestudio";

const config = {
  radius: [24, 0, 64],
  offset: { type: "pair", of: { offsetX: [0, -100, 100], offsetY: [0, -50, 50] } },
} satisfies DialConfig;

type Values = ResolvedValues<typeof config>;
```

The public types include control configs, `TransitionConfig`, `DialKitController`, `DialKitValueUpdates`, `ControlMeta`, `PanelConfig`, and `Preset`. Timeline config and value types are exported alongside them.
