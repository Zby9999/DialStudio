# 分组、标签等结构信息是数据，不写在代码里

代码里只声明每个控件的键名、类型、范围和默认值，值的访问路径是平的（`hero.dotSize`）。控件属于哪个 Section、排第几、标签、提示、是否归档，都和当前值一样存在 JSON 里。添加、移动、改名只能通过 `dialstudio` 命令完成；归档与恢复也有命令，另外侧栏里也可以做（Ticket #13，见文末的实现说明）。

上游的分组就是配置对象的嵌套，值的访问路径跟着嵌套走，所以把一个控件移到别的分组既要改配置又要改所有用到它的代码。这让"整理"又慢又容易出错，而 agent 做添加、修改、整理的速度正是本项目的性能目标（相对上游 ≥10 倍）。结构变成数据后，整理是一条命令，不改代码，不触发热更新；命令同时是名字长度和分组容量的第一道校验。

## Considered Options

- **结构留在代码里，由命令改写源码**：整理速度相近，光读代码就能看到完整面板。放弃的原因：动态写法的配置改写不了，每次整理都触发热更新。

## Consequences

光读代码看不到标签和分组，要用 `dialstudio list`。手写声明而没走命令的控件，在补上标签之前会在开发期报警。

## Implementation notes (Ticket #13)

- **Archived is `structure.archived: true`** in the Subject's file, read by `isArchived` in `src/store/structure.ts` for the page and the command line. `dialstudio archive|restore <subject>...` (`src/cli/archive.ts`) change only that field.
- **The sidebar may archive and restore too.** This is the one exception to "only through `dialstudio` commands": the issue asks for both entries in the sidebar, and a person tidying the sidebar should not need a terminal. `DialStore.setArchived` changes the field in the page's copy of the structure and writes the file like a value change. The page's bridge (`src/vite/client.ts`) keeps that mark over a concurrent change from elsewhere, as it keeps the page's own values; every other structure field stays theirs.
- **Not undoable.** Undo covers values only (#16); archiving and restoring are not on the stack.
