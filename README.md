# Dialstudio

A workbench for tuning design parameters beside the page. Adjust values, keep them in your project's files, and edit animation timing in your running app.

Dialstudio is a personal hard fork of [DialKit](https://github.com/joshpuckett/dialkit) 2.3.0 by Josh Puckett (MIT). It keeps only the React and plain JavaScript adapters; see [`docs/adr/`](docs/adr/) for why, and [`GLOSSARY.md`](GLOSSARY.md) for the vocabulary. The JavaScript API still uses DialKit's names (`useDialKit`, `DialRoot`, the `DialKit` global); only the package and the command are called `mallestudio`.

[Quick start](#quick-start) · [Variants](#variants) · [Controls](#controls) · [Panel API](#panel-api) · [Play bar](#play-bar) · [Stage aspect](#stage-aspect) · [Timeline](#timeline) · [Save changes](#save-changes) · [Reference](docs/reference.md)

## Quick start

| Adapter | Install | Import from | Requires |
| --- | --- | --- | --- |
| [React](#react) | `npm install -D mallestudio motion` | `mallestudio` | React 18+ |
| [Plain JavaScript](#plain-javascript) | `npm install -D mallestudio` | `mallestudio/vanilla` | — |

Or let `npx mallestudio init` do the install and the line below for you: it detects Vite, Next.js or a site without a bundler, creates `dialstudio/`, and checks the workbench opens (see [setting a project up](docs/reference.md#setting-a-project-up)).

Otherwise, add one line to your project so the panel can save tuned values into your code. You do this once; after that a small helper starts and stops with your dev server.

| Setup | Add | In |
| --- | --- | --- |
| Vite, TanStack Start, React Router | `plugins: [dialkit()]`, imported from `mallestudio/vite` | `vite.config` |
| Astro | `vite: { plugins: [dialkit()] }`, imported from `mallestudio/vite` | `astro.config` |
| Next.js 15 and 16 | `export default withDialKit(nextConfig)`, imported from `mallestudio/next` | `next.config` |
| webpack, Rspack | `plugins: [dialkit()]`, imported from `mallestudio/webpack`; webpack also needs `mode: "development"` | Your webpack or Rspack config |
| Anything else | `mallestudio -- <your dev command>` | The `dev` script in `package.json` |

The last row is a fallback that works only when your bundler passes `process.env.DIALKIT_WRITER` to browser code; see [setup](docs/reference.md#setup).

For plain Vite:

```ts
import { defineConfig } from "vite";
import { dialkit } from "mallestudio/vite";

export default defineConfig({
  plugins: [dialkit()],
});
```

When you start the dev server, the terminal prints `[mallestudio] Save changes is on`. The helper runs only in development and adds nothing to production builds. You can skip this step: the panel then offers **Copy prompt** instead. See [setup](docs/reference.md#setup) for every framework.

Declare each Subject (a thing on the page you tune) anywhere, and mount one root to display them all. A Subject has a label (the first argument, in English: the initials bar shows its first letter; the labels of controls, Sections and options are Chinese by default), a key (`id`, a stable English name unique in the project) and flat controls; development throws when one is missing or a control group is nested.

### React

```tsx
import { DialRoot, useDialKit } from "mallestudio";
import "mallestudio/styles.css";

export default function App() {
  const values = useDialKit("Card", {
    radius: [24, 0, 64],
    color: "#a78bfa",
  }, { id: "card" });

  return (
    <>
      <div style={{ borderRadius: values.radius, background: values.color }}>Card</div>
      <DialRoot />
    </>
  );
}
```

In the Next.js App Router, use Dialstudio in a client component.

### Plain JavaScript

```js
import { createDialKit, createDialRoot } from "mallestudio/vanilla";
import "mallestudio/vanilla/styles.css";

const card = document.querySelector("#card");
const root = createDialRoot();
const kit = createDialKit("Card", { radius: [24, 0, 64] }, { id: "card" });

kit.subscribe(values => {
  card.style.borderRadius = `${values.radius}px`;
});
```

`subscribe` runs immediately and on every change; `kit.values` reads a snapshot. Call `kit.destroy()` and `root.destroy()` on teardown.

Without a bundler, load `dist/vanilla/browser.global.js`, which exposes a `DialKit` global, and `dist/vanilla/styles.css`. See the [plain HTML example](examples/vanilla). To keep values in files and use the workbench, serve the site with `npx mallestudio serve` from its folder instead of another static server (see [the workbench](#the-workbench)).

### Tune, save, remove

Dialstudio is meant to be temporary:

1. Tune values in the running app.
2. Press **Save changes**. Dialstudio writes the values you changed into the file that declares the panel and leaves the rest of the file alone. Anything it can't write is copied as a prompt for your AI agent.
3. When you're done, remove Dialstudio: the panel calls, the root, the helper line, and the package.

Without the helper, step 2 is **Copy prompt**: it copies the values with an instruction your agent can apply, followed by a short request to add the helper line.

## Controls

Define controls with a flat object: one key per control. A value's path is the Subject key and the control key (`card.radius`), and the returned values are flat too. Sections, labels and hints are not in code: they are data in the Subject's file (see [Sections, labels and hints](#sections-labels-and-hints)).

| Control | Definition | Returned value |
| --- | --- | --- |
| Slider | `radius: [24, 0, 64]` or `[24, 0, 64, 2]` with a step | `number` |
| [Seed](docs/reference.md#seeds) | `pattern: { type: "seed", default: 7 }` | Signed 32-bit integer |
| Inferred slider | `scale: 1.2` | `number` |
| Toggle | `visible: true` | `boolean` |
| Text | `title: "Hello"` | `string` |
| Color | `accent: "#a78bfa"`, or `{ type: "color", default: "#a78bfa", tokens: ["--brand"] }` | CSS color string, or a token reference such as `var(--brand)` |
| Select | `layout: { type: "select", options: ["stack", "grid"] }` | Selected string |
| Image | `cover: { type: "image", options: ["/cover.jpg"] }` | URL or data URL |
| Pair | `padding: { type: "pair", of: { padLeft: 16, padRight: 16 }, range: [0, 64], lock: "unlocked" }` | `padLeft`, `padRight` (numbers, each under its own key); `padding` is `true` while locked |
| Position (a pair) | `offset: { type: "pair", of: { offsetX: [0, -1, 1, 0.01], offsetY: [0, -1, 1, 0.01] } }` | `offsetX`, `offsetY`, each with its own range |
| Spring | `motion: { type: "spring", visualDuration: 0.3, bounce: 0.2 }` | `TransitionConfig` |
| Easing | `motion: { type: "easing", duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }` | `TransitionConfig` |
| Action | `shuffle: { type: "action" }` | Calls `onAction(path)` |

A nested group (`shadow: { blur: [12, 0, 40] }`) or a key with a `.` throws in development. Put the controls side by side (`shadowBlur`) and group them in a Section.

Colors accept hex, RGB, HSL, OKLCH, and Display P3. Choose **OKLCH** in the [color picker](docs/reference.md#colors) to adjust lightness (L), chroma (C), hue (H), and opacity (A) independently. The color sample above the sliders updates as you edit. Drag a slider or use the arrow keys. Click a rounded number to see or edit its full CSS value. Hover over a swatch or Tab to it to see the name of a color token from the page. Choosing the token keeps its CSS reference, `var(--name)`.

Images accept local uploads up to 10 MB, which never leave the browser. See the [control reference](docs/reference.md#controls) for every option.

## Variants

Explore styles in one Work with the **Variants** strip below the stage. Each Cover represents a combination of the Work’s [Seeds](docs/reference.md#seeds). Browsing one Subject’s Seed keeps the other Seeds unchanged. For independent pages, compare Works in Multiview. For a few named choices, use a Select.

Try this inside a React component with the Vite plugin running. Open the workbench once to register Ink in the default Work.

```tsx
const ink = useDialKit("Ink", {
  size: [62, 0, 100, 1],
  gap: [2, 0, 12, 1],
  weight: [400, 100, 900, 100],
  pattern: {
    type: "seed", default: 7,
    rules: {
      size: { min: 20, max: 44, step: 2 },
      gap: { oneOf: [0, 2, 4] },
      weight: { oneOf: [400, 700] },
    },
  },
}, { id: "ink" });
return <div style={{ fontSize: ink.size, letterSpacing: ink.gap, fontWeight: ink.weight }}>Ink</div>;
```

Read the Variants summaries in `list`, then sample without changing the selection. Seed 7 sets 38 px type with no extra spacing. Seed 9 sets 44 px type with 4 px spacing. Hover to compare, then leave the strip to see the selection again.

```sh
mallestudio list ink --work default
mallestudio variants ink
mallestudio variants ink --sample 7,8,9 --json
```

If the letters feel too large and heavy, narrow the size range, skip 30 px and drop weight from generation. Fresh choices now use weight 400. The stage, Covers and hover preview follow the Work’s data without reloading or editing source. Existing tuning survives. For a named Work, replace `--work default` with its selector and use that selector once per command.

```sh
mallestudio variants ink set 'size=28..40/2!30'
mallestudio variants ink drop weight
mallestudio variants ink --sample 7,8,9
```

To try a different direction, return to source rules with `clear`, then replace the whole map. Click a Cover to choose and tune it, or run the last two lines to select Seed 8 and adjust its generated 40 px size to 42 px. Switching by CLI starts a fresh choice across the Work. Only the current choice persists.

```sh
mallestudio variants ink clear
mallestudio variants ink set --replace --rules '{"size":{"min":28,"max":40,"step":2},"gap":{"oneOf":[2,4]}}'
mallestudio set ink.pattern 8 ink.size 42
mallestudio get ink.size --json
```

Only on request, save the new rules, Seed and tuning to source. Expect `ink.pattern.rules`, `ink.pattern` and `ink.size` in the saved entries. The final sample shows source rules generating 40 px and a 4 px gap.

```sh
mallestudio save ink --json
mallestudio variants ink --sample 8
```

Keep the default Work’s files with the project. [Production](docs/reference.md#production) uses them to retain the tuned 42 px and also respects rule overrides before Save. See [Variants commands](docs/reference.md#variants-commands) for callbacks, locked Pairs and shared source conflicts.

## Panel API

```ts
useDialKit(label, controls, options);    // React
createDialKit(label, controls, options); // vanilla
```

| Option | Purpose |
| --- | --- |
| `id` | Required. The Subject key: names its file in `dialstudio/`; places that declare the same key with the same label and controls share one set of values, and a different declaration under a key already taken throws in development |
| `defaultCollapsed` | Start this panel closed, overriding the root's `defaultOpen` |
| `onAction` | Receive the path of a clicked action, such as `"shuffle"` |
| `shortcuts` | Assign keyboard shortcuts by control path |

### Update values from code

Use `useDialKitController` in React. Vanilla's `createDialKit` already returns a controller.

```tsx
const dial = useDialKitController("Card", {
  radius: [24, 0, 64],
  shadowBlur: [12, 0, 40],
}, { id: "card" });

dial.setValue("radius", 32);
dial.setValues({ radius: 16, shadowBlur: 8 });
dial.resetValues();
dial.setOpen(false);
```

Read values with `dial.values`.

### Current values live in your project

With the [Vite plugin](#save-changes), `withDialKit` for Next.js, or `mallestudio serve` for a site without a bundler, every change to a Subject is kept in a JSON file in your project, with nothing to save and nothing in browser storage. The values in your code are only defaults.

```tsx
useDialKit("Card", { radius: [24, 0, 64] }, { id: "card" });
// dragging the radius control writes dialstudio/works/default/card.json
```

Reloads and dev server restarts read the file back, and an edit to the file (by you, an agent, or a checkout) shows up in the open page. Agents read and change values with `mallestudio list`, `mallestudio get card.radius` and `mallestudio set card.radius 40`, which checks the value, writes the file and makes the open page follow with a brief highlight on the control. Commit the `dialstudio/` folder to keep values with the code. See [current values](docs/reference.md#current-values). None of this changes your code: when values are right, `mallestudio save card` (or the sidebar's **Save changes**) makes them the new defaults in the source, and reports each value it can't write and why. See [saving](docs/reference.md#saving).

An agent adds a control with one command, `mallestudio add card.shadow slider 12 0 40 --label 阴影 --section 外观`: the declaration goes into the source, the label and Section into the Subject's file, and it prints the path to read (`card.shadow`). `mallestudio add footer --label Footer --beside card` adds a Subject. See [adding controls](docs/reference.md#adding-controls-and-subjects).

Organizing is data too: `mallestudio move`, `label`, `hint` and `section` move and order controls, relabel them, and rename, reorder or collapse Sections by changing only the Subject's file, and `mallestudio copy hero heroHover --label "Hero hover"` makes a Subject with the same controls and its own values. A Section holds at most 12 controls and a Subject at most 8 Sections, so a full Section opens without scrolling at 1280×720; `list` marks what is full. See [organizing](docs/reference.md#organizing). `mallestudio archive card` takes a Subject out of the sidebar while its values still apply, and `mallestudio restore card` puts it back where it was (the sidebar has no buttons for either). See [archiving](docs/reference.md#archiving). A tuned control removed from the code keeps its value as a retired value in the Subject's file, and gets it back when the code declares it again; `mallestudio list` shows retired values and `mallestudio discard card.size` deletes one. See [retired values](docs/reference.md#retired-values). Labels are short: each kind as wide as the narrowest place it is drawn (a control 7 CJK characters, a select option 12, a Section 22; see [the measurements](docs/label-limits.md)), with any explanation in the hint, and a Subject's is in English; commands refuse a label that breaks either rule and the page reports one in development. See [label limits](docs/reference.md#label-limits).

### Projects with multiple Works

Use [a Studio manifest](docs/reference.md#studio-manifest) to give several pages independent tuning, or to compare two sets of values on the same page. During development each named Work uses its own directory in `dialstudio/works/`. Open `__dialstudio` under your server’s base path to compare the Works in Multiview. Click a Cover to tune that Work, then use the back arrow or Esc to return to the same view. Multiview refreshes recently visited Works first, then those closest to the centre of your view. It [reuses unchanged Covers](docs/reference.md#multiview) from IndexedDB when you reopen the same Studio. After editing an imported stylesheet, reload Multiview to refresh the affected Covers. Only the Subject files hold your tuning. Open `__dialstudio?work=day` to go straight to the Work named `day`. Single-page projects need no manifest and keep their existing `default` directory.

For artwork that draws after page load, [tell Dialstudio when the Cover is ready](docs/reference.md#drawing-covers). A named Work opens with its timeline dock hidden by default. Choose **Show timeline** in the sidebar to scrub or edit it. Hiding the dock leaves playback running.

Run `mallestudio set card.radius 40 --work day` or `mallestudio list --work=day` to target the same Work. Put `--work` on `batch` itself. Omit it only when the project has a `default` Work. Current values, control labels, hints, Sections and archive state belong to that Work. Subject labels are shared in source code. **Add** and **Copy** change declarations in shared code. **Save** changes the defaults for every Work using that code. See [Work selection and concurrent edits](docs/reference.md#choosing-a-work).

### Sections, labels and hints

Which Section a control is in, the order, its label and its hint live next to the values, under `structure` in the Subject's file:

```json
{
  "values": { "radius": 24, "shadowBlur": 12 },
  "structure": {
    "sections": [{ "label": "阴影", "controls": ["shadowBlur"] }],
    "controls": {
      "radius": { "label": "圆角", "hint": "卡片四角的半径" },
      "shadowBlur": { "label": "模糊" }
    }
  }
}
```

Controls in no Section come first, in the order the code declares them; then each Section, its controls in the order listed. Sections are one level. Editing `structure` changes the sidebar at once, with no reload or hot update, and changes no value or code: a control's path stays `card.shadowBlur` whichever Section it is in. A hint shows when the pointer rests on the control. A control with no label shows its key and warns in development. `mallestudio list` prints labels, hints and Sections. See [structure](docs/reference.md#sections-labels-and-hints).

Use `mallestudio set card:圆角 20 hero.titleSize 68` to change two values in one undo step. A label must match exactly one control in the named Subject. To inspect the layout, run `mallestudio list --brief card`. In `mallestudio move card.shadow tint --section 外观` the second key inherits the first Subject. Add `--brief` right after `move` for a short success reply.

For several changes in one request, use `mallestudio batch '[["label","card.radius","圆角"],["set","card:圆角","20"]]'`. Each step sees earlier edits. All steps must pass before any file changes. Use separate commands for separate undo steps, even when editing the same control quickly. See the [CLI examples](docs/reference.md#from-the-command-line).

### The workbench

Run `npx mallestudio doctor` from the project root to check host wiring, agent setup and layout conflicts. Pass `--url <printed-workbench-url>` to verify the running host and its script. See [diagnostics](docs/reference.md#workbench-diagnostics).

The host owns the sidebar. If page content depends on its surroundings, call `isInWorkbench()` from `mallestudio` or `mallestudio/vanilla` (plain HTML uses `DialKit.isInWorkbench()`). It returns true in the Stage and previews, false on standalone pages, during server rendering and in production.

Open the address the dev server prints as `Workbench`:

| Setup | Workbench |
| --- | --- |
| Vite | `/__dialstudio` on the Vite dev server, for example `http://localhost:5173/__dialstudio` |
| Next.js | `next dev` with `withDialKit` prints `[mallestudio] Workbench: http://localhost:<port>/__dialstudio`, a port of its own beside Next's. It passes everything else on to `next dev`, hot updates included; open pages through this port for their values to be kept |
| No bundler | `npx mallestudio serve [<folder>]` serves the folder's files and prints `Page:` and `Workbench:` addresses; current values go in `<folder>/dialstudio/` |

For a site without a bundler, `mallestudio serve` supports byte ranges so the browser can seek through local video when you drag the [Play bar](#play-bar).

Your page runs in the stage, an iframe that is its real viewport, and its controls sit in a sidebar beside it instead of floating over it, so viewport units, `position: fixed`, breakpoints and scrolling follow the stage. At 620px wide or less the controls move below the stage. Collapsing the sidebar also hides the play bar and Variants. `Cmd+\` (`Ctrl+\`) or the arrow button collapses the sidebar and gives the stage the whole window. `Cmd+Z` (`Ctrl+Z`) undoes the last change of values and `Cmd+Shift+Z` (`Ctrl+Shift+Z` or `Ctrl+Y`) redoes it: your drags and clicks and an agent's `mallestudio set` alike, across every Subject on the page; a whole drag is one step, and values put back are kept like any change. The history lasts until the page in the stage fully reloads, and a text field keeps its own undo. Control shortcuts work whether focus is in the stage or the sidebar. Opened directly, the page keeps its floating panel. React and vanilla pages both work.

Click anywhere on the stage to close a sidebar color picker, image picker or dropdown. The same click still activates a button or focuses a field on your page.

## Panel layout

```tsx
<DialRoot position="top-right" />
```

Floating panels are draggable and collapse to an icon, and every registered panel appears as a section of the one root. Set `mode="inline"` to place the panel in your own layout:

```tsx
<aside style={{ width: 300 }}>
  <DialRoot mode="inline" />
</aside>
```

In vanilla, pass the container: `createDialRoot({ mode: "inline", target: aside })`. Inline panels and custom layouts also work inside shadow roots.

| Setting | Default | Options |
| --- | --- | --- |
| `position` | `"top-right"` | `"top-right"`, `"top-left"`, `"bottom-right"`, `"bottom-left"` |
| `mode` | `"popover"` | `"popover"`, `"inline"` |
| `defaultOpen` | `true` | Initial open state |
| `onOpenChange` | — | Open state callback |
| `productionEnabled` | Development only | Render the editor in production; a production build of `mallestudio` (its `production` export condition) has no editor to render |
| `subject` | — | Show only the Subject with this key (the workbench's initials bar sets it); omit to show every Subject |

`productionEnabled` hides only the editor. Code that reads its values keeps running, with the current values in the Subject files ([production](docs/reference.md#production)).

## Shortcuts

```tsx
useDialKit("Card", { radius: [24, 0, 64], visible: true }, {
  id: "card",
  shortcuts: {
    radius: { key: "r", mode: "fine" },
    visible: { key: "v" },
  },
});
```

Hold **R** and scroll to adjust the radius, or press **V** to toggle visibility. Shortcuts pause while you type in a field. Every control is also keyboard accessible: Tab to a slider and use the arrow keys, or press Enter to type a value. See the [keyboard reference](docs/reference.md#keyboard) for interaction modes and the full key map.

## Play bar

Play, pause and replay go in the play bar at the bottom of the workbench's stage (or, for a page with replay only, the title bar's replay button), never in a sidebar button of your own: in development, a button whose key or label is play, pause, replay, 播放, 暂停, 继续 or 重播 (any case, spaces ignored, also run together like `PlayPause`) throws, and `mallestudio add` refuses it. Give the bar a duration, and render at the time it gives you:

```tsx
import { usePlaybar } from "mallestudio";

function Card() {
  const time = usePlaybar({ duration: 2 }); // seconds, 0..2
  return <div style={{ transform: `translateX(${time * 100}px)` }} />;
}
```

```js
import { createPlaybar } from "mallestudio/vanilla";

const bar = createPlaybar({ duration: 2, onTime: (time) => draw(time) });
```

The bar is the clock: it plays from 0 on its own, and the page draws whatever time it is given, so dragging or clicking the track scrubs the page with it, frame by frame. Space plays and pauses, ← and → step one frame (1/60 s), with focus in the stage or the sidebar. While a page has a play bar these keys are the bar's, except on a control (a field, a button, a slider), where they stay the control's. An optional `onReplay` runs when the bar starts over.

A page that can't render at a given time (a CSS animation, a spring library) can only start over. Give it a replay callback and no duration. There is then no bar: the title bar (the row with the Subject's title and the toolbar, in the sidebar or the floating panel) has a ↺ replay button, and a change in a transition control replays once when it is done (a drag let go, a mode switched, a curve entered), never mid-drag:

```tsx
usePlaybarReplay(() => setRun((n) => n + 1)); // React
createPlaybarReplay(() => restart());        // vanilla
```

In the workbench the bar (a clock's) sits below the stage, beside the sidebar, so the page's viewport is shortened by it and nothing is covered. Opened directly, the page draws the bar itself, floating at the bottom of the window, in development only; in production there is no bar and the clock simply plays once.

## Stage aspect

A page made for a fixed aspect, such as a 3:4 poster, declares it, and the workbench's stage keeps that aspect, centred, with the surround colour around it, however the window, the sidebar or the play bar change:

```tsx
useStageAspect("3:4");     // React, from "mallestudio"
setStageAspect("3:4");     // vanilla, from "mallestudio/vanilla"
```

Or in the HTML: `<html data-dialstudio-aspect="3:4">`. The stage and hovered Seed preview use the same whole-pixel viewport. Transparent areas show the stage background. A page opened directly fills its window as before. See [Stage aspect](docs/reference.md#stage-aspect).

## Timeline

Define animation clips in code, then scrub, zoom, move, and resize them in the dock, or edit their values and curves.

```tsx
import { DialTimeline, useDialTimeline } from "mallestudio";
import "mallestudio/styles.css";

export default function App() {
  const timeline = useDialTimeline("Card", {
    enter: {
      at: 0,
      duration: 0.6,
      from: { y: 24, opacity: 0 },
      to: { y: 0, opacity: 1 },
      transition: { type: "spring", bounce: 0.2 },
    },
  });

  const { opacity, y } = timeline.enter.current;

  return (
    <>
      <div style={{ opacity, transform: `translateY(${y}px)` }}>Card</div>
      <DialTimeline />
    </>
  );
}
```

| Adapter | Create | Read a clip | Dock |
| --- | --- | --- | --- |
| React | `useDialTimeline` | `timeline.enter.current` | `<DialTimeline />` |
| Vanilla | `createDialTimeline` | `timeline.values.enter.current` | `createDialTimelineRoot()` |

Timelines support sequences, per-property tracks, groups, loops, and versions, keep their values like panels, and expose `play()`, `pause()`, `replay()`, and `seek(seconds)`. Mount one dock for all of them. It works without `DialRoot` and has the same production defaults.

The dock has an icon button for **Copy prompt** and, with the helper, one for **Save changes**. Save writes the tuned timings and values into the timeline's config. Before removing Dialstudio, replace the `current` bindings with your production animation; the Copy prompt includes a handoff note for that. Hiding the dock leaves the timeline running. The [timeline guide](docs/timeline.md) covers timing, interpolation, loops, and the dock.

## Save changes

With the [helper line](#quick-start) in your project, the panel toolbar shows a wide **Save changes** button and an icon-only **Copy prompt** button. The timeline dock shows both as icons. Without the helper, the toolbar shows a single **Copy prompt** button.

Save changes writes the selected version's values into the file that declares the panel or timeline. It can write changed Seed rules, a changed Seed and other values that differ from both the declared and effective defaults. Generated values alone leave the source untouched. Saved values become declared defaults. Generated controls still reset to their Seed defaults. In the Ink example, Save declares 42 px and Reset returns to 40 px. React keeps the page’s values and versions through the hot update. `mallestudio save <subject>` (or `--all`) does the same from the command line, without the helper.

| Save reads | Meaning |
| --- | --- |
| **Save changes** (dimmed) | No changes are eligible for Save. Generated values can differ from source. |
| **Saving…** | The values are being written |
| **Saved** | Every changed value was written |
| **Saved 3 of 4** | Some values couldn't be written, such as an uploaded image |
| **Couldn't save** | Nothing was written |

Values Save can't write are copied as a prompt for exactly those values, and the Copy icon shows a check. If the browser blocks that copy, the Copy icon is highlighted for up to ten seconds and one click copies it.

Saving is on by default. To turn it off for everyone, pass `save: false`, as in `dialkit({ save: false })`. To turn it off just for yourself, set `DIALKIT_SAVE=0` when you start the dev server. Either way the panel offers Copy prompt only; with Vite, current values are still kept in `dialstudio/`. See [Save changes](docs/reference.md#save-changes) for what it writes, what it leaves to Copy prompt, and troubleshooting.

## TypeScript and custom layouts

Each adapter exports its config and value types, and values are inferred from your config. Use `satisfies DialConfig` for a config defined separately.

Individual controls and `DialStore` are exported for building your own layout. A slider given `defaultValue` marks it with a dot and holds a drag there for `DEFAULT_DETENT_PX` pixels (also exported). In vanilla, `mountSlider(host, props)` and its siblings each return `update(props)` and `destroy()`. See [custom layouts](docs/reference.md#custom-layouts).

## Migrating from DialKit

`npx mallestudio migrate --export-script` prints a script for the DialKit page's console that saves its panels and stored values. `npx mallestudio migrate dialkit-export.json` turns them into a plan (`dialstudio/migrate-plan.json`) with Subjects, Sections, short labels and replay. Running it again with `--write` writes the Subject files, changes the code it can follow, and lists what is left to do by hand. For Next.js and Vite, the report names the DialKit aliases it finds in the exported config, shows which ones `--write` can remove and explains how to handle the rest. See [migrating from DialKit](docs/reference.md#migrating-from-dialkit) and [how to check a migrated page](docs/reference.md#check-a-migrated-page).

## Agent Skill

`npx mallestudio install-skill` installs the Skill that teaches agents to guide Variants exploration, pick the right control, group by meaning, tidy before adding and leave defaults alone until you say save. See [agent Skill](docs/reference.md#agent-skill).

The [Skill evaluation guide](eval/skill/README.md#verifying-v1) explains how to verify the 48 reviewed cases. The runner checks the frozen set before starting an agent. The [v1 results](eval/skill/results-v1.md) cover three consecutive runs of the revised Skill, including the two replies that failed a removal check.

## Contributing

Run `npm run benchmark:speed` to compare 30 offline tasks against DialKit 2.2.1 and 2.3.0. The [speed benchmark](docs/speed-benchmark.md) records calls, tool input and output tokens, elapsed time and the remaining gaps.

Maintainers can use the [release checklist](docs/releasing.md) to test one package archive and verify the public installation.

Issues and specs live in this fork's [GitHub Issues](https://github.com/Zby9999/DialStudio/issues). Run `npm run typecheck` and `npm test` before submitting; `npm test` builds the package and runs every browser test headlessly. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [release guide](docs/releasing.md).

Based on [DialKit](https://github.com/joshpuckett/dialkit), created by [Josh Puckett](https://joshpuckett.me), author of [Interface Craft](https://interfacecraft.dev/). [MIT License](LICENSE).
