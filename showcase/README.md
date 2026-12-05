# 组件展示页

把 Dialstudio 的每一种控件放进一个页面，用真实组件渲染，用来在工作台里调外观。它用的是本仓库的构建（`../dist`），不是 npm 上的包；React、Motion、Vite 取自仓库根目录的 `node_modules`，不用另装依赖。

```sh
npm run showcase          # 在仓库根目录：先构建，再在 5180 端口启动
```

打开 <http://localhost:5180/__dialstudio>（工作台）。改 `src/` 的样式时，另开一个终端跑 `npm run dev`（tsup 监听构建），改完刷新工作台即可。

## 里面有什么

| Subject | 内容 |
| --- | --- |
| Appearance（appearance） | 工作台自己的外观（#50）：`theme.css` 的设计变量，分灰阶、字体、字号字重、尺寸、圆角、阴影与遮罩、工作台深色、工作台浅色八个 Section。拖动时侧栏、首字母栏、播放条、舞台实时变化。见下文 |
| Basics（basics） | 滑杆、checkbox、文本（含占位）、颜色（hex 与 oklch）、下拉、图片，以及用成对控件调的位置（偏移：水平、垂直） |
| Motion（motion） | 过渡编辑器：spring（时间与物理两种写法）和 easing |
| Sections（sections） | 布局、阴影、高级三个 Section，高级默认收起。Section、标签和提示是数据，写在 `dialstudio/works/default/<键名>.json` 的 `structure` 里（ADR 0003），代码里不能嵌套 |
| Buttons（actions） | 单个按钮，和 Section「按钮组」里连续的三个按钮。播放类按钮不能放进侧栏（会报错），所以这里没有重播 |
| Spacing（spacing） | 两根滑杆；标签与「Sections」首字母相同，用来演示首字母栏的冲突规则（按钮显示「Se」「Sp」） |
| Pairs（pairs） | 成对控件（#22，布局 #63）：一行调两个值，各有键名和三个字以内、能自己说清楚的名字（值名），不显示总标签，锁在最右单独一格。内边距未锁、外边距已锁（锁定时拖任意一个两个一起动）、间隔没有锁、位置的两个值各有范围，可为负（位置用成对控件调，二维拖拽已移除，#56）；每个值都有滑杆的默认值点和停顿。舞台右侧的"偏离默认"和"回到默认"切换两种状态，下面的方框按这些值画内边距和间距 |
| Defaults（defaults） | 默认值（#14）：滑杆轨道上的点和拖过默认值时的停顿；颜色、下拉、checkbox、文本、图片、过渡编辑器偏离默认值时出现 reset 按钮。舞台右侧的"偏离默认"和"回到默认"把整个 Subject 切到两种状态 |
| Archived（shelved） | Archiving (#13): `structure.archived` is `true` in its file, so it is in neither the initials bar nor the sidebar, yet its value still applies (the tilt of the grid tiles). The sidebar has no archive or restore button (#77): `dialstudio restore shelved` brings it back, `dialstudio archive <subject>` archives one |

工作台侧栏左侧的首字母栏每个 Subject 一个按钮，点击切换侧栏显示的 Subject，悬停显示完整标签，选中的 Subject 刷新后保持（存在宿主页的 `localStorage`，键名 `dialstudio.workbench.subject`）。顶栏的"只有一个 Subject 的页面"打开 `lone.html`，那里只有一个 Subject，首字母栏不出现；从那里返回，首字母栏随页面切换回来。

顶栏的"播放条：可拖动"打开 `playbar.html`：页面按播放条给的时间渲染（`usePlaybar`），舞台底部的播放条可以播放、暂停、重播、拖动和点击跳转，空格和左右方向键也能用。"播放条：只有重播"打开 `replay.html`：页面是 CSS 动画，只给重播回调（`usePlaybarReplay`），播放条只有重播按钮，没有进度。

顶栏的"颜色 token"打开 `tokens.html`（#23）：页面根元素上有几个颜色变量（`--brand`、`--accent`、`--ink`，`--space` 是长度，不列出）。Subject「Tokens」（`tokens`）有三个颜色控件（自选、品牌色、无 token），对应四种状态：`pick` 的弹层里列出页面的 token（有 token），当前是自选的颜色，在弹层里可以点选 token 或自选新色；`chosen` 选中了 `--brand`，值是引用 `var(--brand)`（选中 token）；`none` 在配置里写了 `tokens: []`，只有取色器；顶栏的"没有 token 的页面"打开 `tokens-bare.html`，页面根元素上没有颜色变量，颜色控件退回只有取色器（没有 token 时退回）。顶栏的"换品牌色"改页面上 `--brand` 的值，`chosen` 的色块和舞台里的方块跟着变，值仍是引用。

顶栏的"海报（3:4）"打开 `poster.html`（#18）：页面用 `useStageAspect('3:4')` 声明固定比例，工作台里舞台按 3:4 显示，在可用区域里居中，四周是四周底色（`--dialstudio-surround`）；改窗口大小、收起或展开侧栏、拖 Appearance 的侧栏宽度，比例都不变。海报按 `vw` 排版，所以随舞台缩放。Subject「Poster」（`poster`）调底色、文字色、标题字号和留白。直接打开 `poster.html` 时页面照常占满窗口。

主页舞台底部是时间轴 dock（`Intro`）。舞台右侧用真实的 `ButtonGroup` 组件渲染一组按钮，因为侧栏只渲染配置里的控件。

顶栏可以切换浅色、深色和跟随系统。工作台的宿主页目前只跟随系统，所以展示页在舞台里时会直接改宿主页侧栏的 `data-theme`，以及宿主页 `<html>` 的 `data-theme`（宿主页自己的颜色，见 `theme.css` 的 `.dialstudio-host`；同源，见 ADR 0004）。这只是展示页的做法，`src/` 不依赖它。

控件的当前值和结构（Section、标签、提示）写在 `showcase/dialstudio/works/default/*.json`，和产品里一样提交进 git（ADR 0002、0003）。

## Appearance：Dialstudio 调自己

主页的"Appearance"Subject 把 `src/styles/theme.css` 的设计变量做成控件：Slate 灰阶 11 级（`--dial-slate-*`）、字体、字号字重、行高与各处内距、圆角、阴影与遮罩（深浅各一套），加上工作台宿主页的 `--dialstudio-*`（侧栏宽度、边线和文字、舞台和四周的底色）。颜色角色（表面、文字、边框……）不是控件：`theme.css` 里每个角色在深色和浅色里各固定取灰阶的一级，拖动灰阶的一级，用它的角色都跟着变。字体是下拉（Chakra Petch 或系统字体），等宽数字是开关，和视觉线的「主题」Subject 一样。

不在里面的 `--dial-*`：颜色角色（见上）；`--dial-section-header-height`（由行高算出）；颜色控件内部的 `--dial-color-*`；时间轴 dock 的 `--dial-timeline-*` 宽度和表头高度（时间轴自己的排版，窄屏另有一套，Section 也没有空位）。代码在 `showcase/src/appearance.ts`（变量表，以及读写 `theme.css`）、`showcase/src/use-appearance.ts`（在页面里生效）和 `showcase/save-appearance.ts`（保存命令）。

- **默认值就是 `theme.css`**：页面启动时从 `theme.css` 读出每个变量的值作为默认值，所以默认外观和没有这个 Subject 时一模一样。
- **怎么生效**：当前值生成一张样式表，叠在 `theme.css` 上面，同时放进舞台里的页面和宿主页，拖动时立即生效，不刷新。播放条、只有重播、单个 Subject 这三页不显示这个 Subject，但会读它留存的值，所以外观在这几页里一致。
- **留存**：当前值和 Section、中文标签一起在 `dialstudio/works/default/appearance.json`，这个文件进 git。
- **保存（检查点）**：调到满意后，把当前值保存为新的默认值，也就是写进 `theme.css`：

  ```sh
  npm run appearance:save
  ```

  它把 `appearance.json` 的当前值写到 `src/styles/theme.css` 对应的变量（浅色值同时写进 `data-theme="light"` 和跟随系统两处），别的地方一字不改。之后 `theme.css` 本身就是这套外观，再打开展示页外观不变（默认值也随之变成这些值）。这一步改变所有项目里工作台的外观，单独开 PR，等确认。可以用 `-- --values <文件> --theme <文件>` 指定别的文件。
- **直接改 `theme.css`**：没动过的控件，当前值等于旧默认值，下次打开时跟着新的默认值走，所以直接改 `theme.css` 照样看得到；动过的控件保留调过的值，盖在 `theme.css` 上，要看 `theme.css` 的值就先在侧栏把它 reset。

对比改动前后的外观：`node scripts/screenshot-showcase.mjs <目录> [--root <另一个 checkout>] [--hide-subject appearance]` 截图，`node scripts/screenshot-showcase.mjs --compare <目录甲> <目录乙>` 逐像素比较（同一份代码连跑两次也会有零星像素差几级灰度，那是抗锯齿抖动：至多 64 个像素、每个通道至多差 8 时标出来但不算不同）。
