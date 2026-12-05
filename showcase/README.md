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
| 分组（sections） | 布局、阴影、高级三个 Section。Section、标签和提示是数据，写在 `dialstudio/works/default/<键名>.json` 的 `structure` 里（ADR 0003），代码里不能嵌套 |
| 按钮（actions） | 单个按钮，和 Section「按钮组」里连续的三个按钮 |

舞台底部是时间轴 dock（`Intro`）。舞台右侧用真实的 `ButtonGroup` 组件渲染一组按钮，因为侧栏只渲染配置里的控件。

顶栏可以切换浅色、深色和跟随系统。工作台的宿主页目前只跟随系统，所以展示页在舞台里时会直接改宿主页侧栏的 `data-theme` 和底色（同源，见 ADR 0004）。这只是展示页的做法，`src/` 不依赖它。

控件的当前值和结构（Section、标签、提示）写在 `showcase/dialstudio/works/default/*.json`，和产品里一样提交进 git（ADR 0002、0003）。
