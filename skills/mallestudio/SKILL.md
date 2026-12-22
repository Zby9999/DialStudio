---
name: mallestudio
description: Set up mallestudio / MalleStudio (装上 mallestudio, 装上 Dialstudio, 调参工作台). Use for Dialstudio projects with dialstudio/, useDialKit or createDialKit. Compare Works in a Studio with Multiview, explore Seed styles in Variants (探索风格, 换一批, 收窄范围), add or organize sliders, colours, pairs and playback, find tuning controls, or save defaults (保存).
---

# MalleStudio

## Workbench and layout contract

1. **Host layout.** The Manager at `/__dialstudio` owns the sidebar, title and Subject bars, Play bar, Variants strip and Stage framing. Never build a `#panel` sidebar, fake it with `createDialRoot({ mode: 'inline' })` or `<DialRoot mode="inline" />`, hide `.dialkit-panel-toolbar` or override `--dial-slate-*` in page CSS.
2. **Comparison.** Declare independent compositions, plates or pages as Works in `dialstudio/studio.json` for Multiview. Never build a thumbnail strip or destroy and remount `createDialKit` to switch plates. Use Variants (Seed) for styles within one Work. A Subject tunes one thing in that Work.
3. **Stage.** Declare a fixed aspect with `useStageAspect` or `setStageAspect`. Let the host frame the page. Never wrap it in a custom Stage.
4. **Data.** Use the `mallestudio` CLI for structure, labels, Sections, hints, current values and Variants rule overrides. Keep tuning in `dialstudio/` file sync. Never add a `localStorage` fallback.

Run `mallestudio doctor --url <printed-workbench-url>` before handoff. Fix errors and rerun. For page-specific behavior use `isInWorkbench()` from `mallestudio` or `mallestudio/vanilla`, or `DialKit.isInWorkbench()` in HTML. It covers Stage and preview frames. Never guess private attributes.

For 装上 mallestudio, 装上 Dialstudio or a new project, follow [install.md](install.md). For multiple Works or a fixed frame, see [Studio and Stage examples](install.md#studio-and-stage). For individual edits, see [commands](commands.md).

## Guide a Variants session

1. **Choose what should vary.** Run `mallestudio list` for the intended Work. Pick 3–6 controls that change the character of the image. For lettering, try size, spacing and weight. Leave positioning alone if moving the text might crop it.
2. **Set safe limits.** Use at most one Seed per Subject. Start with [rules on existing keys](commands.md#variants). For coordinated palettes or shapes, use a pure synchronous `derive(seed)` in the declaration. Its valid values win over rules. For a Pair declared locked, target one member for both.
3. **Show the range.** Run `mallestudio variants ink --sample 7,8,9` for the Ink example. Explain what varies and invite a comparison. “Size runs from 20 to 44 px in steps of 2, spacing is 0, 2 or 4 px, and weight is 400 or 700. Hover over 7 and 9. Which spacing reads better?” Pause motion to compare at the same time.
4. **Refine one round at a time.** For smaller type, try `mallestudio variants ink set 'size=24..32/2'`. Use `mallestudio variants ink drop weight` to stop varying weight or `mallestudio variants ink set 'weight=700'` to target 700. Dropping a rule restores the declared default on fresh choices unless a locked Pair or `derive` supplies the value. Existing tuning survives rule changes. Use `set --replace --rules` with a complete JSON map to swap dimensions or `mallestudio variants ink clear` to follow source again. Repeat the sample and describe what changed. These edits update Covers and live previews for this Work without editing source or reloading. Pass the same `--work` throughout a named Work session.
5. **Let the user choose.** Hover previews without selecting. Click a Cover, then tune the selected result. Only the current Seed combination and its tuning persist. Returning through Variants recalls other choices in this tab. A CLI Seed switch starts from defaults across the Work. [Save](#defaults-and-saving) only on request.

Samples omit page callbacks. Check `mallestudio get ink.size --json` after selecting. If `derivePending` is true, open the development page and check again. The dot, 12 CSS px drag Detent and reset follow `effectiveDefault`.

## Adding a control

Do these in order for every control you add.

1. **Look.** Run `mallestudio list` (or `mallestudio list <text>`). Done when you know which Subject the new control belongs to and every Section that Subject already has.
2. **Tidy first.** Apply the [tidy check](#tidy-check) to that Subject. Done when every finding is either fixed with a command or put to the user as a question.
3. **Choose the control** from [Choosing a control](#choosing-a-control). Done when the need maps to exactly one row of the table.
4. **Name it** by the [naming rules](#naming). Done when the key, label, Section and hint are written down.
5. **Add it:** `mallestudio add <subject.control> <type> … --label <label> --section <Section> [--hint <hint>]`. A new Subject first: `mallestudio add <subject> --label <English label> --beside <subject>` (or `--file <file>`). On `error:`, read the one line, fix the cause, run it again.
6. **Wire it.** Read the value by the `in code:` path the command printed and use it in the component. Done when the page uses the value and the typecheck passes.

## Choosing a control

| The need | Control | How |
| --- | --- | --- |
| Play, pause, replay, scrub an animation | Play bar | `usePlaybar({ duration })` (React) / `createPlaybar({ duration, onTime })` (vanilla) and render at the time it gives. The bar also restarts, so a page that can render any moment uses the play bar even when the user asks only to replay or restart. A page that can only restart (a CSS animation, a one-shot effect): `usePlaybarReplay(cb)` / `createPlaybarReplay(cb)`, which puts ↺ in the title bar. Playback is never a sidebar button: `add` refuses play, pause and replay buttons. |
| Two numbers that go together: left and right spacing, top and bottom, width and height | Pair | `add s.padding pair padLeft=16 padRight=16 0 64 --names 左边距,右边距 --label 边距`; `--lock` when they are often equal |
| A position, an offset (X and Y) | Pair, a range each (it replaces the removed 2D pad) | `add s.offset pair offsetX=0,-100,100 offsetY=0,-50,50 --names 水平,垂直 --label 偏移` |
| On or off, show or hide | Checkbox | `toggle [true\|false]` |
| A colour the page already has (brand, ink, background) | Colour on a token | `add s.border color 'var(--brand)'`: the value is a reference that follows the token. The page's tokens are its `:root` CSS variables (read its stylesheets); `list` shows the ones it has listed as `color tokens …`. To put an existing colour control on a token: `set s.tint --brand`. |
| A new colour, including a shade relative to an existing colour | Colour | Choose a concrete `color <hex>` default. If the user asks for a lighter or darker shade, check which colours the page already defines. When none matches, compute the shade once and give the control its own value. Create a new shared token or a live link to the original only when the user asks for one. |
| Browse repeatable choices for a Work | Seed | One per Subject. Use `add ink.pattern seed 7 --label 图案 --rules '{"size":{"oneOf":[24,36]}}'` after declaring Size. |
| One number with a range | Slider | `slider <default> <min> <max> <step>`; give the step (1 for pixels) |
| Pick one of a few | Select | `select a=甲 b=乙 [--default a]` |
| Timing of a motion | Transition | `transition [<json>]` |
| Words shown on the page | Text | `text [<default>]` |
| Which picture is shown | Image | `image <url>... [--default <url>]` |
| A one-off action that is not playback (shuffle, regenerate) | Action | `action`, wired through `onAction` |

## Grouping

- **A Subject is one thing you can point at on screen**: the title, the background, the card, the particles. Its label is English.
- **One state is one Subject.** A hover state, a pressed state, a mobile layout of the same thing each get their own Subject: `mallestudio copy hero heroHover --label "Hero hover"` gives the same controls with values of their own.
- **A Section is one direction of adjustment** inside a Subject. Pick its label from this list first, in this order:

  | Section | Holds |
  | --- | --- |
  | 布局 | position, size, spacing, alignment |
  | 外观 | shape, radius, border, shadow, opacity, blur |
  | 颜色 | colours |
  | 文字 | font size, weight, line height, letter spacing, the words |
  | 动效 | durations, delays, transitions, motion distance |
  | 交互 | how it answers hover, press, drag, scroll |
  | 内容 | which items, images or parts are shown |

  A direction outside the list gets a short name of its own (粒子, 光照).
- A Section holds at most 12 controls and a Subject at most 8 Sections (`MAX_CONTROLS_PER_SECTION`, `MAX_SECTIONS_PER_SUBJECT` in `src/capacity.ts`; the command refuses more).

## Tidy check

Before every add, look at the Subject through `list` and fix what you find. Moves, relabels and Section changes are data only (no code, no value changes), so make them yourself and tell the user afterwards what you moved:

- A control in no Section while the Subject has Sections → `move … --section`.
- A Section named outside the list for a direction the list has → `section <subject> <old> --rename <word>`.
- A Section that would pass 12, or mixes two directions → split it by direction with `move … --section`.
- Two Sections for one direction → `move` the controls into one.
- A label too long or with an explanation in it → `label` shorter, the explanation into `hint`.
- A control that tunes another thing on screen, or another state of this one (悬停, 按下) → it belongs in its own Subject: propose the move as a question (below).

Some fixes remove something. Ask the user first, with the exact items, and wait for a yes before doing any of it:

- taking a control out of the code: delete its key from the config by hand (its tuned value is retired, not lost, but the control leaves the sidebar);
- `mallestudio discard` (a retired value cannot come back);
- moving a control to another Subject: `mallestudio add` it to the other Subject (`copy` for a new state), wire the new path, then delete the old key from the first Subject's config in the code by hand;
- removing a Subject, or archiving one the user has not called done.

Check the user's wording before changing an existing control. Include the outcome in your final reply, even when nobody can answer now.

- **Explicit removal.** If the user clearly identifies a control and asks to remove it, check its current value against its default, then take the key out of the declaration. Preserve the visible effect unless the user asked to change it too. Name the removed control and explain how to restore it. A tuned value retires and comes back when the same Subject declares the same key and type again. A value at its default leaves no retired entry. In that case, explain how to restore the control with its original default.
- **Replacement.** A request to replace one adjustment with another can leave the old control's fate open. Keep it working and ask a direct question naming it. If both controls can work together, add the new one now. Otherwise wait for the answer.
- **Ambiguous name.** If several controls match, name the candidates and ask which to remove before changing any of them.
- **Permanent deletion.** `discard` always needs separate approval.

## Naming

- **Key**: English, camelCase, letters and digits, starting with a letter (`padLeft`, `heroHover`). Unique in its Subject; a Subject key unique in the project. Keys never change, so choose them for what the value is, not where it sits.
- **Label**: short and natural, what the user would call it, Chinese for controls, Sections, options and pair value names, English for Subjects. Widths in CJK characters (a Latin letter about 0.6): control 7, option 12, a pair's value name 5, Subject 18, action button 20, Section 22 (`LABEL_LIMITS` in `src/label-limits.ts`, measured in `docs/label-limits.md`). Each limit is only what fits: write the shortest natural label. Each value name of a pair says on its own what it is (上边距, not 上).
- **Hint**: every explanation, unit or caveat goes in `--hint`, never in the label.

## Defaults and saving

Use `mallestudio set` for tuning. Only when asked, run `mallestudio save <subject>` (or `--all` for all Subjects). Save can change shared source rules, a changed Seed and tuning that differs from both declared and effective defaults. A successful rule edit removes this Work’s override. Report saved items and every refusal with its reason. Never change another Work to bypass a conflict.
