# MalleStudio commands

Run setup commands from the project root. For doctor in another directory, pass `--root <project>`. Run tuning commands from the project or any folder in it (`npx mallestudio …`, or `--root <project>`). A control is `<subject>.<control>`. Output is one line per item; `--json` gives the same structured. Check failures for `error:` and any partial Save results. `mallestudio --help` lists every option.

## Set up

```sh
mallestudio doctor [--root <dir>] [--json] [--url <workbenchUrl>]  # read-only, errors exit 1
mallestudio install-skill --project  # refresh both project copies and the AGENTS.md entry
mallestudio init                     # Vite, Next.js or no bundler: install, wire, make dialstudio/, check the workbench (install.md)
```

## Read

```sh
mallestudio list                     # every Subject, Section and control: key "label" = value (default …) type
mallestudio list 圆角                 # only what matches a label, key or Section: finds the key behind a Chinese label
mallestudio list --brief card        # check grouping, labels, hints and room without reading every value
mallestudio get card.radius          # card.radius = 32 (default 24)
```

`list` marks `(12 controls: full)` on a Section and `(8 Sections: full)` on a Subject at a limit, `archived` on an archived Subject, and `retired` lines for tuned values whose control left the code.

## Change values

```sh
mallestudio set card.radius 40                       # card.radius 32 → 40; the running page follows
mallestudio set card:圆角 40                         # exact label in Card, only when it identifies one control
mallestudio set card.radius 40 card.visible false    # several, all or none
mallestudio set card.tint --brand                    # a colour token by name, kept as var(--brand)
```

For a single request changing several values, pass every target and value to one `set`, even across Subjects. This validates the whole request before writing and keeps it one undo step. Use separate commands for changes the user wants to undo separately. Values outside the range, wrong types and unknown options are refused. Give one value per control. Different values for a key and its label in one command cancel the whole request. If a label is ambiguous, use the key or ask which control the user means.

## Add

```sh
mallestudio add card.shadow slider 12 0 40 1 --label 阴影 --section 外观 --hint 投影的模糊半径
mallestudio add card.visible toggle true --label 显示 --section 内容
mallestudio add card.tint color "#223344" --label 底色 --section 颜色
mallestudio add card.border color 'var(--brand)' --label 边框色 --section 颜色   # on the page's --brand token
mallestudio add card.cover image /a.jpg /b.jpg --label 封面 --section 内容
mallestudio add card.layout select stack=堆叠 grid=网格 --label 排列 --section 布局
mallestudio add card.motion transition --label 弹性 --section 动效
mallestudio add card.padding pair padLeft=16 padRight=16 0 64 --names 左边距,右边距 --label 边距 --section 布局 --lock
mallestudio add card.offset pair offsetX=0,-100,100 offsetY=0,-50,50 --names 水平,垂直 --label 偏移 --section 布局
mallestudio add card.shuffle action --label 打乱
mallestudio add footer --label Footer --beside hero  # a new Subject, next to hero's declaration
mallestudio add panel --label Panel --file src/scene.js
mallestudio copy hero heroHover --label "Hero hover" # another state: same controls, its own values
```

`add` prints `in code: <path>`, the name to read the value by. A config built by a function is refused with the line to write by hand; then add `--no-code` to record the label, Section and value only.

## Variants

Start with an existing Ink Subject in the default Work without these keys. Add the targets before the Seed, then use size and gap in pixels and weight as the font weight in the page.

```sh
mallestudio add ink.size slider 62 0 100 1 --label 大小
mallestudio add ink.gap slider 2 0 12 1 --label 字距
mallestudio add ink.weight slider 400 100 900 100 --label 字重
mallestudio add ink.pattern seed 7 --label 图案 --rules '{"size":{"min":20,"max":44,"step":2},"gap":{"oneOf":[0,2,4]},"weight":{"oneOf":[400,700]}}'
```

Inspect and sample without selecting. `list` shows each target’s Variants range or choices and exclusions. `mallestudio list --json` includes each seeded Subject’s `variants` with `sourceRules` and `effectiveRules`. For a named Work, replace `--work default` below and supply the same `--work <id>` once per command, including setup and Save.

```sh
mallestudio list ink --work default
mallestudio variants ink
mallestudio variants ink --sample 7,8,9 --json
```

Narrow size, exclude 30 and let weight return to 400 on fresh choices. A rule edit keeps existing tuning. It changes only this Work’s data and refreshes Covers and hover previews without a reload or a source edit.

```sh
mallestudio variants ink set 'size=28..40/2!30'
mallestudio variants ink drop weight
mallestudio variants ink --sample 7,8,9
```

Start over from source, then try just size and spacing. Each `set` replaces named rules in a complete Work override. `--replace` supplies the entire map. Use `mallestudio variants ink set --replace --rules '{}'` separately to disable all rules while keeping any callback. Only `clear` resumes following source during exploration.

```sh
mallestudio variants ink clear
mallestudio variants ink set --replace --rules '{"size":{"min":28,"max":40,"step":2},"gap":{"oneOf":[2,4]}}'
mallestudio set ink.pattern 8 ink.size 42
mallestudio get ink.size --json
```

Seed 8 now generates size 40 and gap 4. The explicit size 42 survives. Samples omit any page-only `derive`. If the selected Subject reports `derivePending`, open the development page and repeat `get` until it clears before saving.

## Organize (data only: no code, no value changes)

```sh
mallestudio move card.shadow card.tint --section 外观          # a new Section label makes the Section
mallestudio move --brief card.shadow tint --section 外观       # the same move, prints ok on success
mallestudio move card.shadow --section 外观 --before card.tint # or --after
mallestudio move card.visible --no-section
mallestudio label card.radius 圆角
mallestudio hint card.radius 卡片四角的半径                      # no text removes the hint
mallestudio section card 外观 --rename 样式
mallestudio section card 样式 --before 布局 --collapsed          # --expanded: start open
mallestudio archive card                                       # out of the sidebar, values still apply; when the user is done with it
mallestudio restore card
```

## Combine steps in one request

```sh
mallestudio batch '[["label","card.radius","圆角"],["set","card:圆角","20"],["get","card.radius"]]'
```

Use `batch` when one request needs several known steps. Each step is an array of strings starting with `list`, `get`, `set`, `move`, `label`, `hint` or `section`. Steps see earlier results. A rejected step leaves every file alone. Only the final values reach the page, in one undo step. Structure changes stay outside undo. Put `--root` and `--json` on the outer command. For shorter text replies, put `--brief` immediately after each organizing command that only needs to confirm success.

## Ask the user first

```sh
mallestudio discard card.size        # deletes a retired value for good
```

## Only when the user says save

```sh
mallestudio save card                # write eligible changes to source
mallestudio save ink --json          # the final rules, Seed 8 and size 42 above
mallestudio save --all
```

Save writes a changed rule map to the Seed in shared source and removes the saved override. It also writes a changed Seed and tuning that differs from both declared and effective defaults. Check `saved` and `notSaved`, including `ink.pattern.rules`. Conflicting rules in another Work can block the rule edit. Verify with `mallestudio variants ink --sample 8`. Production uses the default Work’s files, including unsaved rule overrides. Ship those files or rebuild with them to keep size 42 and its generated target 40.
