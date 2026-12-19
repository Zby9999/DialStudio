# Dialstudio

A workbench for tuning design parameters beside the page, hard-forked from DialKit 2.3.0. People drag controls, agents change values with commands, and both change the same data.

Each term is named in English with the Chinese word people use for it in brackets; the user and agents say these words in Chinese too. Words under _Avoid_ stay as written, Chinese included, since they are the words to steer away from in either language.

## Language

### What gets tuned

**Studio**:
A set of Works put side by side to compare. Its Works can each be a separate small project. The project declares them in `dialstudio/studio.json`. A project without a Studio keeps one default Work.
_Avoid_: Lab, 工作区 (workspace), 项目集 (project set), 画廊 (gallery)

**Work (作品)**:
A thing made on purpose that can be compared side by side with other Works: a page address plus its own set of current values, with its own Subjects. Two Works can be entirely different small projects, or the same code with a different set of values.
_Avoid_: Version, 变体 (variant), preset, 方案 (scheme), 小项目 (small project), 标签页 (tab)

**Subject**:
One thing in the picture that is tuned on its own, such as a poster's title, background or particles. In the interface it is one initial button on the left of the sidebar (a large group).
_Avoid_: 面板 (panel), panel, 项目 (project), 大分组 (large group; that is only how it looks)

**Section**:
One direction of tuning within a Subject, such as position, colour or motion. One level only, never nested.
_Avoid_: folder, 小分组 (small group), 子分组 (subgroup)

**Control (控件)**:
One row in a Section that tunes a single value (or a pair of values).
_Avoid_: 参数项 (parameter item), dial, 选项 (option)

**Pair (成对控件)**:
A control that tunes two numbers side by side in one row, such as left and right spacing, or a position's X and Y (each with its own range). Each value has its own key, read directly by the component (`hero.padLeft`, `hero.padRight`), and its own shown name (a **value name**). It may declare a **lock**: when locked the two values are equal, and the lock's state is kept as a value under the pair's own key (`hero.padding`), kept with the current values. With no lock declared there is no lock button; a pair with a lock shares one range for both values. It takes one place in a Section. It replaces upstream's two-dimensional drag control, pad (pad's removal is #56).
_Avoid_: 双滑杆 (double slider), 联动滑杆 (linked slider), pad, 二维拖拽 (2D drag)

**Value name (值名)**:
The shown name of each value in a pair, drawn in its own short track, with a shorter length limit than a label.
_Avoid_: 子标签 (sub-label), part

**Archive (归档)**:
A state of a Subject: its values apply as usual, but it does not appear in the sidebar, and it can be restored.
_Avoid_: 关掉 (turn off), 隐藏 (hide), 删除 (delete)

### Names

**Key (键名)**:
The stable English identifier of a control or Subject, never shown to people; it does not change when the label changes.
_Avoid_: id, 名字 (name)

**Label (标签)**:
The name shown in the interface, with a limit on how wide it is drawn. A Subject's label is English only (printable ASCII: letters, digits, spaces and keyboard punctuation), since the initials bar shows its first letter; every other label (a control's, a Section's, an option's, a value name) is Chinese by default.
_Avoid_: 名字 (name), 标题 (title)

**Hint (提示)**:
A note on a control, shown only on hover. Explanations go here, not into the label.
_Avoid_: 描述 (description), 备注 (remark)

### Values

**Default value (默认值)**:
The value a reset returns to. For a generated control this is its Seed default for the current choice. Other controls use their declared defaults.
_Avoid_: 初始值 (initial value), 基准值 (baseline value)

**Declared default (声明默认值)**:
The value the author supplies in code, including an implied default when the declaration omits it. The Subject file records these in `defaults`.

**Seed default (Seed 默认值)**:
The value a Subject generates for a control from its selected Seed before tuning. The effective defaults for the Subject combine these values with the selected Seed and the declared defaults of all remaining controls.

**Seed rule (Seed 规则)**:
A rule that chooses a value for a control in the same Subject. Its key names the value, including either member of a Pair. The Seed's source declaration supplies the starting rules. A synchronous `derive` function in the page can coordinate several values and override a rule.

**Seed rule override (Seed 规则覆盖)**:
The complete set of rules a Work currently uses for one Subject in place of the source rules. The Subject file stores it in `seedRules`. An empty override leaves only declared defaults and `derive`. Removing the override follows the source rules again.

**Detent (停顿)**:
When a slider is dragged past its default value for the current choice, the value holds at the default for a short stretch of pointer travel, then follows the pointer again once past it. Dragging only; the keyboard and typed numbers have none.
_Avoid_: 吸附 (snap), 磁吸 (magnet), snap

**Reset button (reset 按钮)**:
The button a control without a track shows when its current value differs from the default for the current choice. Clicking it returns to that default. It does not appear when the value equals the default.
_Avoid_: 重置全部 (reset all), 恢复按钮 (restore button)

**Current value (当前值)**:
The value a control has in effect right now. Every change is kept automatically, with no saving needed and nothing lost.
_Avoid_: 已存值 (stored value), persist 值 (persisted value)

**Retired value (退役值)**:
A tuned current value whose control left the code, kept under `retired` in the Subject's file with the default and declaration it had. It applies to nothing and is not shown in the sidebar; when the code declares a control of that key and type again, it becomes the current value again. An untouched generated value is not kept. A value tuned away from its previous Seed default is kept even when it equals the declared default. Only `mallestudio discard` deletes one, so removing a control from the code never loses what was tuned.
_Avoid_: 留存值 (留存 means a current value being kept), 已删除的值 (deleted value), 回收站 (recycle bin), 归档 (归档 is Archive, for Subjects)

**Save (保存)**:
The explicit operation that writes a changed Seed and eligible tuning to the declared defaults in code. A control other than the Seed must differ from both its effective and declared defaults. Save waits for pending generation to finish.
_Avoid_: 提升为默认 (promote to default), 固定下来 (pin down), 写回 (write back), 烘焙 (bake)

**Color token (颜色 token)**:
A CSS variable on the page's root element whose value is a colour (such as `--brand`), which a colour control can pick directly. Once picked, the current value is a **reference** to it, `var(--brand)`, not a colour value: when the token's colour changes, everything using it follows. Dialstudio's own `--dial-*` variables do not count.
_Avoid_: 色板 (swatches), 调色板 (palette), 主题色 (theme colour), 颜色变量 (colour variable; a variable is not always a colour)

**Seed variant (Seed 变体)**:
The result of one combination of the Work’s Seed values. Each Subject generates its own defaults. The full combination identifies the tuning to recall. Only the current choice and its tuning persist. A workbench tab remembers tuning for other choices in memory.
_Avoid_: 变体 (variant), 作品 (Work; a Seed variant is not a Work of its own)

### Interface

**Workbench (工作台)**:
The whole interface Dialstudio wraps around the page, made of the sidebar, the stage and the area below the stage.
_Avoid_: Studio (Studio means a set of Works), 面板 (panel), 外壳 (shell)

**Title bar (标题栏)**:
The row at the top of the sidebar (or of the floating panel when the page is opened directly) with the shown Subject's title and the toolbar buttons. It stays put when another Subject is chosen; the workbench's own replay button sits there for a page with replay only.
_Avoid_: header, 顶栏 (top bar), 工具栏 (toolbar; the toolbar is only the buttons in it)

**Stage (舞台)**:
The area that shows the content being tuned, opposite the sidebar; it is the page's viewport. A page made for a fixed aspect (a 3:4 poster) declares it, and the stage keeps that aspect, centred, with the surround colour around it (#18). The aspect is the page's, not a Subject's value.
_Avoid_: 画布 (canvas), 预览区 (preview area), 主界面 (main view)

**Multiview**:
The mode that lays out the covers of every Work in a Studio on one canvas that pans and zooms, to compare them. Covers are arranged automatically and cannot be placed by hand. It sits one level above Variants.
_Avoid_: 画廊 (gallery), 标签栏 (tab bar)

**Variants**:
The mode that browses the current Work's Seed variants quickly on a scrollable strip at the bottom of the stage.
_Avoid_: 幻灯片 (slideshow), filmstrip

**Cover (封面)**:
The thumbnail picture standing for a Work or a Seed variant.
_Avoid_: 缩略图 (thumbnail), 截图 (screenshot)

**Play bar (播放条)**:
The component at the bottom of the stage that plays, pauses, replays and shows progress. It appears only when the page has a clock (renders by time). A page with replay only has no play bar: replay is a button the workbench puts in its title bar (the sidebar row with the shown Subject's title and the toolbar; the floating panel's title bar when the page is opened directly), and a finished change in a Transition control replays once by itself. Playback lives only in these two places; playback buttons an agent declares itself are always refused.
_Avoid_: 时间轴 (timeline; a timeline means the full form with a track), 进度条 (progress bar), 播放按钮 (play button)
