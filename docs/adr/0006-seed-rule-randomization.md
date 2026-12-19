# Generate defaults independently for each Seed and control key

A Work can have several Subjects with a Seed. Changing any one selects a new combination for the whole Work. A Subject computes its own defaults using only its own signed 32-bit Seed. Authors can reorder controls, change labels and move Sections without changing the outcome.

## Effective rules per Work (#168)

Read `seedRules` from the selected Work's Subject file when present. Otherwise use the Seed's source `rules`. Both maps use the same version 1 algorithm and validation. A plain Seed can acquire an override without changing the declaration. The page always applies its own `derive` last. If a later code change removes a control, the page drops its override entry so tuned values can retire. Removing the last target leaves an empty override.

`mallestudio variants <subject> set` replaces the named rules in the effective map. With `--replace` it supplies the entire map. `drop` removes keys from that map. An omitted key starts at its declared default unless a locked Pair or the callback supplies a value. `set --replace --rules '{}'` disables every declarative rule. `clear` removes the override and follows the source again.

For the selected Seed, compare current values to the previous effective defaults and carry only tuning over the new defaults. Keep explicit pending edits even when they equal a provisional result. The page updates reset targets and renders visible Covers and hover previews from the new inputs, even when all current values stay the same. Rule edits preserve the undo and redo stacks. Undoing a previous edit back to an untouched value uses that choice's new default.

## Selection

1. Start with the declared defaults and put the candidate Seed in its own slot.
2. Apply each rule to a flat key in this Subject. Numbers use the control grid, with optional bounds, step, candidates and exclusions. Toggles, selects and images with options have finite choices. Text, colors and transitions require explicit candidates. Keep color references such as `var(--brand)` intact and respect the author's token list. Actions, upload-only images, Seeds and lock keys cannot be targets.
3. Call the optional pure, synchronous `derive(seed)` once per calculation. A legal callback value overrides even a rule exclusion. Ignore illegal entries and report the Subject and cause. A throw or asynchronous result leaves the declarative results intact.
4. A declared locked Pair accepts one member rule and applies it to both members. A callback may supply either member or two equal values. Conflicting members invalidate that part of the callback together.
5. The result is the effective default map, E(s). Overlay the tab's edits for the complete combination and then explicit edits, respecting the current Pair lock. Repeating the current choice preserves tuning.

## Algorithm version 1

Encode `JSON.stringify([1, seed | 0, key, attempt])` as UTF-8, starting at attempt zero. The integer conversion canonicalizes negative zero. Start the FNV-1a hash at `0x811c9dc5`. XOR each byte into it and multiply by `0x01000193`. Apply MurmurHash3 fmix32 with unsigned shifts and low 32-bit multiplication.

```js
h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
const word = (h ^ (h >>> 16)) >>> 0
```

For a candidate count from 1 through 2³², accept a word below `Math.floor(2 ** 32 / count) * count`. Otherwise increment the attempt and hash again. The chosen index is `word % count`. This avoids modulo bias. Numeric grids map the index past sorted exclusions without allocating the full range. For key `size`, Seed 7 selects 50 in 0–99 and 38 in 20–44 by twos. For Seed −1 and 2,147,483,649 choices, reject 4,029,093,577 and accept 1,809,585,709.

## File and command boundary

The Subject file keeps declared defaults D, current values, and only the current choice's `seedState` with version, key, seed and generated values. Without that field a legacy file starts from its recorded defaults. The tab alone remembers inactive edits. A hot update compares previous values with their previous effective defaults. Only tuned values retire, even when a tuned value equals D. Restoration reconciles against the new declaration without adding a history step.

The CLI resolves the override against the mirrored declaration. Samples show declarative results and flag any pending callback. It never imports project code to calculate defaults. For `hasDerive` it publishes provisional results with `pending.explicitKeys`, including explicit values equal to provisional results. The page runs the callback before exposing the choice, preserves those edits and clears pending through the guarded file writer. A value command and its callback form one undo step. Settling a rule edit adds none. An unmounted Subject can complete the calculation on registration.

Save waits for the page to finish pending calculations. It can write a selected Seed that differs from D. Every other value must differ from both E(s) and D. Save changes only a safely identified default and refuses to synthesize a Seed override that could discard rules or a callback. A plain Seed without either option keeps its previous behavior.
