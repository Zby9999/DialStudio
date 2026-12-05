# 组件展示页

把 Dialstudio 的每一种控件放进一个页面，用真实组件渲染，用来在工作台里调外观。它用的是本仓库的构建（`../dist`），不是 npm 上的包；React、Motion、Vite 取自仓库根目录的 `node_modules`，不用另装依赖。

```sh
npm run showcase          # 在仓库根目录：先构建，再在 5180 端口启动
```

打开 <http://localhost:5180/__dialstudio>（工作台）。改 `src/` 的样式时，另开一个终端跑 `npm run dev`（tsup 监听构建），改完刷新工作台即可。

## 里面有什么

| Subject | 内容 |
| --- | --- |
| Theme | 设计变量：Slate 色板 11 级、字体与字重、字号、行高、间距、圆角。默认值取自 Figma "DialStudio — Compact (Slate)"，改动在工作台里实时生效 |
| Basics | 滑杆、checkbox、文本（含占位）、颜色（hex 与 oklch）、下拉、图片、二维拖拽 |
| Motion | 过渡编辑器：spring（时间与物理两种写法）和 easing |
| Sections | 布局、阴影等控件；Section 是数据，写在 `dialstudio/works/default/sections.json` 的 `structure` 里（ADR 0003），代码里不能嵌套 |
| Actions | 单个按钮，和连续的按钮（按钮组） |

舞台底部是时间轴 dock（`Intro`）。舞台右侧用真实的 `ButtonGroup` 组件渲染一组按钮，因为侧栏只渲染配置里的控件。

顶栏可以切换浅色、深色和跟随系统。工作台的宿主页目前只跟随系统，所以展示页在舞台里时会直接改宿主页侧栏的 `data-theme` 和底色（同源，见 ADR 0004）。这只是展示页的做法，`src/` 不依赖它。

控件的当前值写在 `showcase/dialstudio/`，不进 git。

## Theme：在工作台里调新风格

`src/tokens.ts` 把 `theme.css` 的设计变量做成 Theme Subject，默认值是 Figma 的新风格。颜色只调色板的 11 级，各个颜色角色（背景、文字、边框、胶囊等）在深浅两套里各取第几级，按 Figma 的 "DialStudio Theme" 固定在 `ROLES` 里。

这些值以样式表的形式叠在 `theme.css` 上面，展示页和工作台侧栏都会生效。`theme.css` 本身不变。你调好、说"这版可以"之后，把当前值保存成默认值，再抄进 `theme.css`，这一步就是一个检查点 PR。当前值和其他 Subject 一样，留存在 `showcase/dialstudio/` 里。
