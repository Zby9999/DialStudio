# Dialstudio commands

Run from the project or any folder in it (`npx dialstudio …`, or `--root <project>`). A control is `<subject>.<control>`. Output is one line per item; `--json` gives the same structured. A failed command prints one `error:` line saying why and writes nothing. `dialstudio --help` lists every option.

## Set up

```sh
dialstudio init                     # Vite, Next.js or no bundler: install, wire, make dialstudio/, check the workbench (install.md)
```

## Read

```sh
dialstudio list                     # every Subject, Section and control: key "label" = value (default …) type
dialstudio list 圆角                 # only what matches a label, key or Section: finds the key behind a Chinese label
dialstudio list --brief card        # check grouping, labels, hints and room without reading every value
dialstudio get card.radius          # card.radius = 32 (default 24)
```

`list` marks `(12 controls: full)` on a Section and `(8 Sections: full)` on a Subject at a limit, `archived` on an archived Subject, and `retired` lines for tuned values whose control left the code.

## Change values

```sh
dialstudio set card.radius 40                       # card.radius 32 → 40; the running page follows
dialstudio set card:圆角 40                         # exact label in Card, only when it identifies one control
dialstudio set card.radius 40 card.visible false    # several, all or none
dialstudio set card.tint --brand                    # a colour token by name, kept as var(--brand)
```

For a single request changing several values, pass every target and value to one `set`, even across Subjects. This validates the whole request before writing and keeps it one undo step. Use separate commands for changes the user wants to undo separately. Values outside the range, wrong types and unknown options are refused. Give one value per control. Different values for a key and its label in one command cancel the whole request. If a label is ambiguous, use the key or ask which control the user means.

## Add

```sh
dialstudio add card.shadow slider 12 0 40 1 --label 阴影 --section 外观 --hint 投影的模糊半径
dialstudio add card.visible toggle true --label 显示 --section 内容
dialstudio add card.tint color "#223344" --label 底色 --section 颜色
dialstudio add card.border color 'var(--brand)' --label 边框色 --section 颜色   # on the page's --brand token
dialstudio add card.cover image /a.jpg /b.jpg --label 封面 --section 内容
dialstudio add card.layout select stack=堆叠 grid=网格 --label 排列 --section 布局
dialstudio add card.motion transition --label 弹性 --section 动效
dialstudio add card.padding pair padLeft=16 padRight=16 0 64 --names 左边距,右边距 --label 边距 --section 布局 --lock
dialstudio add card.offset pair offsetX=0,-100,100 offsetY=0,-50,50 --names 水平,垂直 --label 偏移 --section 布局
dialstudio add card.shuffle action --label 打乱
dialstudio add footer --label Footer --beside hero  # a new Subject, next to hero's declaration
dialstudio add panel --label Panel --file src/scene.js
dialstudio copy hero heroHover --label "Hero hover" # another state: same controls, its own values
```

`add` prints `in code: <path>`, the name to read the value by. A config built by a function is refused with the line to write by hand; then add `--no-code` to record the label, Section and value only.

## Seed choices

For an existing Ink Subject without a Seed, with a `--brand` color on the page root, add the targets first.

```sh
dialstudio add ink.size slider 62 0 100 1 --label 大小
dialstudio add ink.padding pair left=8 right=8 0 32 --names 左边距,右边距 --label 边距 --lock
dialstudio add ink.tint color '#224466' --label 颜色
dialstudio add ink.pattern seed 7 --label 图案 --rules '{"size":{"min":20,"max":44,"step":2},"left":{"oneOf":[8,16]},"tint":{"oneOf":["var(--brand)"]}}'
dialstudio get ink.size --json
```

Add `derive: seed => ({ right: 8 + (seed & 7) })` to the Seed in source and open the development page so it records the callback. Valid callback values override rules. For a Pair declared locked, generate one side for both. Locking in the sidebar gives both tracks the first member's Detent. Unlock to tune each member independently.

```sh
dialstudio set ink.pattern 8 ink.size 52 --json
dialstudio get ink --json
dialstudio get ink.size --json
```

The CLI uses rules and leaves callbacks to the page. When `derivePending` is true the results are provisional. Open the development page, then repeat `get` to confirm completion. The explicit 52 survives. Size has declared default 62 and Seed default 32. Drag through 32 for a 12 CSS px Detent. Reset on Tint restores `var(--brand)` if tuned away. A changed choice starts fresh in the CLI. Only Variants and the page can recall that tab's edits.

## Organize (data only: no code, no value changes)

```sh
dialstudio move card.shadow card.tint --section 外观          # a new Section label makes the Section
dialstudio move --brief card.shadow tint --section 外观       # the same move, prints ok on success
dialstudio move card.shadow --section 外观 --before card.tint # or --after
dialstudio move card.visible --no-section
dialstudio label card.radius 圆角
dialstudio hint card.radius 卡片四角的半径                      # no text removes the hint
dialstudio section card 外观 --rename 样式
dialstudio section card 外观 --before 布局 --collapsed          # --expanded: start open
dialstudio archive card                                       # out of the sidebar, values still apply; when the user is done with it
dialstudio restore card
```

## Combine steps in one request

```sh
dialstudio batch '[["label","card.radius","圆角"],["set","card:圆角","20"],["get","card.radius"]]'
```

Use `batch` when one request needs several known steps. Each step is an array of strings starting with `list`, `get`, `set`, `move`, `label`, `hint` or `section`. Steps see earlier results. A rejected step leaves every file alone. Only the final values reach the page, in one undo step. Structure changes stay outside undo. Put `--root` and `--json` on the outer command. For shorter text replies, put `--brief` immediately after each organizing command that only needs to confirm success.

## Ask the user first

```sh
dialstudio discard card.size        # deletes a retired value for good
```

## Only when the user says save

```sh
dialstudio save card                # write eligible changes to source
dialstudio save ink --json          # Seed 8 and size 52 above, after generation finishes
dialstudio save --all
```

Save writes a changed Seed and other values that differ from both their declared and effective defaults. Rules and callbacks stay in place. In the example the Size dot stays at 32 after Save.
