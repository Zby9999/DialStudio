# 组件展示页

把 Dialstudio 的每一种控件放进一个页面，用真实组件渲染，用来在工作台里调外观。它用的是本仓库的构建（`../dist`），不是 npm 上的包；React、Motion、Vite 取自仓库根目录的 `node_modules`，不用另装依赖。

```sh
npm run showcase          # 在仓库根目录：先构建，再在 5180 端口启动
```

打开 <http://localhost:5180/__dialstudio>（工作台）。改 `src/` 的样式时，另开一个终端跑 `npm run dev`（tsup 监听构建），改完刷新工作台即可。

## 里面有什么

| Subject | 内容 |
| --- | --- |
| 基础控件（basics） | 滑杆、checkbox、文本（含占位）、颜色（hex 与 oklch）、下拉、图片、二维拖拽 |
| 过渡（motion） | 过渡编辑器：spring（时间与物理两种写法）和 easing |
| 分组（sections） | 布局、阴影、高级三个 Section，高级默认收起。Section、标签和提示是数据，写在 `dialstudio/works/default/<键名>.json` 的 `structure` 里（ADR 0003），代码里不能嵌套 |
| 按钮（actions） | 单个按钮，和 Section「按钮组」里连续的三个按钮。播放类按钮不能放进侧栏（会报错），所以这里没有重播 |
| 分隔（spacing） | 两根滑杆；标签与「分组」首字相同，用来演示首字母栏的冲突规则（按钮显示「分组」「分隔」） |
| 成对（pairs） | 成对控件（#22，布局 #63）：一行调两个值，各有键名和三个字以内、能自己说清楚的名字（值名），不显示总标签，锁在最右单独一格。内边距未锁、外边距已锁（锁定时拖任意一个两个一起动）、间隔没有锁、位置的两个值各有范围，可为负（取代 pad 的用法）；每个值都有滑杆的默认值点和停顿。舞台右侧的"偏离默认"和"回到默认"切换两种状态，下面的方框按这些值画内边距和间距 |
| 默认值（defaults） | 默认值（#14）：滑杆轨道上的点和拖过默认值时的停顿；颜色、下拉、checkbox、文本、图片、二维拖拽、过渡编辑器偏离默认值时出现 reset 按钮。舞台右侧的"偏离默认"和"回到默认"把整个 Subject 切到两种状态 |

工作台侧栏左侧的首字母栏每个 Subject 一个按钮，点击切换侧栏显示的 Subject，悬停显示完整标签，选中的 Subject 刷新后保持（存在宿主页的 `localStorage`，键名 `dialstudio.workbench.subject`）。顶栏的"只有一个 Subject 的页面"打开 `lone.html`，那里只有一个 Subject，首字母栏不出现；从那里返回，首字母栏随页面切换回来。

顶栏的"播放条：可拖动"打开 `playbar.html`：页面按播放条给的时间渲染（`usePlaybar`），舞台底部的播放条可以播放、暂停、重播、拖动和点击跳转，空格和左右方向键也能用。"播放条：只有重播"打开 `replay.html`：页面是 CSS 动画，只给重播回调（`usePlaybarReplay`），播放条只有重播按钮，没有进度。

顶栏的"颜色 token"打开 `tokens.html`（#23）：页面根元素上有几个颜色变量（`--brand`、`--accent`、`--ink`，`--space` 是长度，不列出）。Subject「颜色 token」（`tokens`）有三个颜色控件（自选、品牌色、无 token），对应四种状态：`pick` 的弹层里列出页面的 token（有 token），当前是自选的颜色，在弹层里可以点选 token 或自选新色；`chosen` 选中了 `--brand`，值是引用 `var(--brand)`（选中 token）；`none` 在配置里写了 `tokens: []`，只有取色器；顶栏的"没有 token 的页面"打开 `tokens-bare.html`，页面根元素上没有颜色变量，颜色控件退回只有取色器（没有 token 时退回）。顶栏的"换品牌色"改页面上 `--brand` 的值，`chosen` 的色块和舞台里的方块跟着变，值仍是引用。

主页舞台底部是时间轴 dock（`Intro`）。舞台右侧用真实的 `ButtonGroup` 组件渲染一组按钮，因为侧栏只渲染配置里的控件。

顶栏可以切换浅色、深色和跟随系统。工作台的宿主页目前只跟随系统，所以展示页在舞台里时会直接改宿主页侧栏的 `data-theme` 和底色（同源，见 ADR 0004）。这只是展示页的做法，`src/` 不依赖它。

控件的当前值和结构（Section、标签、提示）写在 `showcase/dialstudio/works/default/*.json`，和产品里一样提交进 git（ADR 0002、0003）。
