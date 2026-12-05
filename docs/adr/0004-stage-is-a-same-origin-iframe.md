# 舞台是同源 iframe，宿主页由开发代理提供

工作台是宿主文档（下称宿主页），被调节的页面运行在其中的同源 iframe 里，iframe 就是舞台。宿主页由 Dialstudio 的开发代理提供：代理在 `/__dialstudio` 返回宿主页，其余请求（包括热更新用的 WebSocket）原样转发给项目自己的开发服务器或静态服务器，所以浏览器看到的宿主页和页面同源，项目本身不用改。宿主页通过 `iframe.contentWindow[Symbol.for('dialkit.v2.DialStore')]` 直接拿到页面里那一个 store 对象，读写和订阅都是普通函数调用，不经过跨文档消息（`Symbol.for` 的注册表由同一页面里的所有文档共享）。

选 iframe 是因为舞台必须是页面的真实视口：页面里按视口尺寸、固定定位、断点和滚动写的东西，只有在 iframe 里才会以舞台而不是整个窗口为准。技术验证在三种宿主上都没有发现需要退回的问题。

## 验证

一次性验证在三个副本上做，原项目只读取、未改动：一个真实 Next.js 项目的副本（Next 16，Turbopack）、仓库 `example/` 的副本（Vite 5）、一个无打包器的原生 JS 小站的副本（用 vendored 的 DialKit 浏览器构建，静态服务器提供）。宿主页是左侧一栏加右侧 iframe 的最小页面，检查用无头 Chromium 中的 Playwright 自动完成。

| 问题 | Next.js | Vite | 原生站点 |
| --- | --- | --- | --- |
| 宿主页经代理提供 | 通过 | 通过 | 通过 |
| 热更新 | 改服务端组件后原地更新，宿主页、页面状态和 store 都保留 | 改组件后同上 | 无热更新；只重载 iframe 时宿主页不受影响，重载后重新取到 store |
| 键盘 | 焦点在舞台时宿主页收到空格、Cmd+Z；焦点在侧栏时派发进 iframe 的按键页面收到 | 同左 | 同左 |
| agent 浏览器工具 | 快照含 iframe 内容；按 ref 点击超时，直接打开页面同样超时，与 iframe 无关（原因未查）；坐标点击生效 | 快照含 iframe 内容，按 ref 点击生效 | 同 Vite |
| store 直连 | 同一对象，双向读写和订阅都生效 | 同左 | 同左 |

agent 工具指 Playwright MCP 使用的 AI 快照：iframe 内元素带 `f1e…` 形式的 ref，可以从顶层页面直接定位和操作。

## Considered Options

- **把工作台直接注入页面文档，不用 iframe**：侧栏挤压页面本身。放弃的原因：页面的视口单位、`position: fixed`、媒体查询和滚动仍以整个窗口为准，侧栏挤入后它们就错了，这正是 Spec 要解决的"侧栏挡住页面"。
- **宿主页作为文件放进项目**（Next.js 和 Vite 的 `public/`，原生站点的根目录）：在 Next.js 副本上验证可行，但文件会进生产构建，需要每种宿主各自排除，放的位置也各不相同。
- **为每种框架写插件或路由来提供宿主页**：可行，但要维护三套接入，代理一套就覆盖了三种。

## Consequences

- 只支持同源。宿主页和页面必须从同一个代理地址打开；Next.js 的 `allowedDevOrigins` 这类按主机名放行的检查，代理要和开发服务器用同一个主机名。
- store 属于 iframe 里的文档。每次 iframe 整页加载（导航、整页刷新、原生站点重载）之后，宿主页都要重新取 store 并重新订阅；热更新不会换掉它。
- 宿主页和页面之间的契约就是 store 在 `globalThis` 上的键名。改包名（#3）时这个键名要么不变，要么两边一起改。
- 两个文档各有一套全局对象，跨文档传递的对象不能用 `instanceof` 判断类型（数组用 `Array.isArray`）。
- 键盘转发要写明：工作台的快捷键在宿主页和 iframe 两边都监听；焦点在侧栏时属于页面的按键要显式派发进 iframe，派发的事件 `isTrusted` 为 false，不会触发浏览器默认行为。
- agent 在快照里看到的舞台内元素 ref 带 frame 前缀，Skill 里关于浏览器验证的说明要提到这一点。

## 实现说明（Ticket #17）

- **Vite 不另起代理。** `dialstudio/vite` 插件在 Vite 开发服务器自己的中间件里返回 `<base>__dialstudio` 及其脚本和样式，其余请求本来就由 Vite 处理，所以同源、热更新的 WebSocket 都不需要转发，也不用多开一个端口。这是代理角色在 Vite 上的落地，不是退回"每种框架各写一套"：宿主页本身（`src/workbench/html.ts`）和它的脚本是与宿主无关的同一份，Next.js 和无打包器站点（#19）由独立代理提供同样的文件。
- **宿主页的脚本自带 React。** `dist/workbench/browser.js` 打包了 React 和侧栏用到的全部代码，不经过项目的打包器，也不依赖项目里的 React 版本。
- **侧栏沿用 DialKit 的组件。** 组件通过页面单例（`Symbol.for('dialkit.v2.DialStore')` 等，见 `src/workbench/protocol.ts`）取 store。宿主页在任何 store 代码运行之前，在这些键上放一个转发对象，把每次调用原样交给舞台里那一个 store 对象（仍是普通函数调用）。舞台每次整页加载后换成新的 store，并重新挂载侧栏；页面离开（`pagehide`）时先卸下侧栏。Save changes 用的 source writer 同样从舞台里取。
- **页面在舞台里不画浮动面板。** `DialRoot` 发现自己所在的 iframe 带 `data-dialstudio-stage` 时返回空；直接打开页面时照旧。
- **键盘。** 工作台快捷键（目前是 `Cmd/Ctrl+\` 收起与展开侧栏）在宿主页和舞台两边的 `window` 捕获阶段监听，在舞台里先于页面截下。焦点在宿主页、且没有被侧栏的控件或快捷键用掉的按键，以 `isTrusted` 为 false 的副本派发给舞台里的焦点元素。
