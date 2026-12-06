# Dark only: the light theme is removed

Dialstudio draws in one theme, dark. The `theme` option (`'light' | 'dark' | 'system'`) is gone from `DialRoot`, `DialTimeline` and their vanilla counterparts, and so is the `DialTheme` type; theme.css has no `[data-theme]` or `prefers-color-scheme` blocks, the workbench's host page and the showcase have no theme switch, and the Appearance Subject has no light controls.

The look is tuned against one Figma design, "DialStudio — Compact (Slate)", which is dark. Keeping a light theme meant tuning, saving and testing every colour twice for a theme nobody used, and every look change (the Slate palette, the pills, the label contrast) had to be checked in both. A tool for one person, used in one setting, does not need it.

## Considered Options

- **Keep light, default to dark**: the cost stays (two sets of values, two walk-throughs per change) for an option that is never chosen.
- **Hide the switch but keep the light CSS**: dead code that drifts out of date, since nothing would ever check it.

## Consequences

- Code that passes `theme` keeps compiling in plain JavaScript (the prop is ignored) but fails the TypeScript check; drop the prop.
- The Appearance Subject's keys for the variables that used to have two values keep their `dark…` prefix (`darkShadow`, `darkSurround`…), so values saved before stay valid.
- Bringing light back means a second set of colour roles in theme.css and a way to choose it; the palette itself is shared and would not need to change.
