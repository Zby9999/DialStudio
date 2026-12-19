# Structure such as grouping and labels is data, not code

The code declares only each control's key, type, range and default value, and the path to a value is flat (`hero.dotSize`). Which Section a control belongs to, its position, label, hint and whether it is archived are all stored in JSON, like the current values. Adding, moving, renaming and archiving are done only through `mallestudio` commands.

Upstream's grouping is the nesting of the configuration object, and the path to a value follows the nesting, so moving a control to another group means changing both the configuration and every piece of code that uses it. That makes "organizing" slow and error-prone, and the speed at which an agent adds, changes and organizes is exactly this project's performance goal (≥10× upstream). With structure as data, organizing is one command, with no code change and no hot update; the command is also the first check on label length and Section capacity.

## Considered Options

- **Keep structure in the code and have commands rewrite the source**: organizing would be about as fast, and reading the code alone would show the whole sidebar. Rejected: configuration written dynamically cannot be rewritten, and every organizing step would trigger a hot update.

## Consequences

Reading the code alone does not show labels and grouping; `mallestudio list` does. A control declared by hand without going through a command warns in development until it gets a label.

## Implementation notes (Ticket #13)

- **Archived is `structure.archived: true`** in the Subject's file, read by `isArchived` in `src/store/structure.ts` for the page and the command line. `mallestudio archive|restore <subject>...` (`src/cli/archive.ts`) change only that field.
- **Not undoable.** Undo covers values only (#16); archiving and restoring are not on the stack.

## Seed rules (#161, #168)

The page declares the Seed, the initial rules and any pure `derive` callback. The file mirrors those rules in `declared.controls[seedKey].rules` and records whether the callback exists. Each rule names a flat value key within the Subject. Moving a control between Sections or editing its label leaves its result unchanged.

Each Work can explore a different range on the same page. Its Subject file can hold a complete `seedRules` override. The CLI merges edits into the effective map before storing it. This freezes even the unedited rules until the override is cleared. Storing a partial patch instead would need a separate way to suppress individual source rules.

`mallestudio variants` changes that data through the same guarded publication as other Subject edits. The page keeps the override across writes and hot updates. A rule change adds no value history step. The page recalculates the defaults that existing steps and previews use. See [ADR 0006](0006-seed-rule-randomization.md).
