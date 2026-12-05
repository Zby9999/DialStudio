# 舞台是同源 iframe，宿主页由开发服务器同源提供

工作台是宿主文档（下称宿主页），被调节的页面运行在其中的同源 iframe 里，iframe 就是舞台。宿主页（与宿主无关的同一份 HTML 和一个自带 React 的脚本）在 `/__dialstudio` 返回，其余请求（包括热更新用的 WebSocket）照旧由项目自己的开发服务器或静态服务器处理：Vite 项目由 `dialstudio/vite` 插件在 Vite 开发服务器里直接提供，不另起代理；Next.js 和无打包器站点由 Dialstudio 的开发代理提供，代理把其余请求原样转发。所以浏览器看到的宿主页和页面同源，项目本身不用改。宿主页通过 `iframe.contentWindow[Symbol.for('dialkit.v2.DialStore')]` 直接拿到页面里那一个 store 对象，读写和订阅都是普通函数调用，不经过跨文档消息（`Symbol.for` 的注册表由同一页面里的所有文档共享）。

选 iframe 是因为舞台必须是页面的真实视口：页面里按视口尺寸、固定定位、断点和滚动写的东西，只有在 iframe 里才会以舞台而不是整个窗口为准。技术验证在三种宿主上都没有发现需要退回的问题。

## 验证

一次性验证在三个副本上做，原项目只读取、未改动：一个真实 Next.js 项目的副本（Next 16，Turbopack）、仓库 `example/` 的副本（Vite 5）、一个无打包器的原生 JS 小站的副本（用 vendored 的 DialKit 浏览器构建，静态服务器提供）。宿主页是左侧一栏加右侧 iframe 的最小页面，检查用无头 Chromium 中的 Playwright 自动完成。

| 问题 | Next.js | Vite | 原生站点 |
| --- | --- | --- | --- |
| 宿主页经代理提供 | 通过 | 通过 | 通过 |
| 热更新 | 改服务端组件后原地更新，宿主页、页面状态和 store 都保留 | 改组件后同上 | 无热更新；只重载 iframe 时宿主页不受影响，重载后重新取到 store |
| 键盘 | 焦点在舞台时宿主页收到空格、Cmd+Z；焦点在侧栏时派发进 iframe 的按键页面收到 | 同左 | 同左 |
| agent 浏览器工具 | 快照含 iframe 内容；按 ref 点击超时，直接打开页面同样超时，与 iframe 无关（原因见下）；坐标点击生效 | 快照含 iframe 内容，按 ref 点击生效 | 同 Vite |
| store 直连 | 同一对象，双向读写和订阅都生效 | 同左 | 同左 |

agent 工具指 Playwright MCP 使用的 AI 快照：iframe 内元素带 `f1e…` 形式的 ref，可以从顶层页面直接定位和操作。

Next.js 一列的按 ref 点击超时，在 #19 里查清了：与 Next.js 无关，是页面自己的浮动面板挡住了目标。Playwright 按 ref 点击前要确认点击点上最上层的元素就是目标；那个项目的导航链接在右上角，正好在浮动的 `DialRoot`（`.dialkit-root`）底下，Playwright 报"`.dialkit-root` 的子元素拦截了指针事件"并一直重试到超时。把它隐藏后同样的 ref 点击立即成功；坐标点击不做这项检查，所以"生效"。在最小的 Next.js 夹具上（直接打开、经代理、在舞台里，Playwright 1.64 与 1.65）按 ref 点击都正常。工作台里页面不画浮动的 `DialRoot`，这个问题在舞台里不会出现；直接打开页面时，被它盖住的元素仍会这样超时。

## Considered Options

- **把工作台直接注入页面文档，不用 iframe**：侧栏挤压页面本身。放弃的原因：页面的视口单位、`position: fixed`、媒体查询和滚动仍以整个窗口为准，侧栏挤入后它们就错了，这正是 Spec 要解决的"侧栏挡住页面"。
- **宿主页作为文件放进项目**（Next.js 和 Vite 的 `public/`，原生站点的根目录）：在 Next.js 副本上验证可行，但文件会进生产构建，需要每种宿主各自排除，放的位置也各不相同。
- **为每种框架写插件或路由来提供宿主页**：可行，但要维护三套接入，代理一套就覆盖了三种。仍然不这样做：各宿主共用同一份宿主页和脚本，只有"在哪个端口上提供"不同。Vite 例外，因为 `dialstudio/vite` 插件本来就在 Vite 开发服务器里，在那里提供宿主页就已经同源、不用转发热更新，也不用多开一个端口（Ticket #17）。
- **所有宿主都走独立代理，包括 Vite**：一致，但 Vite 项目要多开一个进程和端口，还要转发热更新的 WebSocket，换不来任何东西。

## Consequences

- 只支持同源。宿主页和页面必须从同一个地址（Vite 开发服务器或代理）打开；Next.js 的 `allowedDevOrigins` 这类按主机名放行的检查，代理要和开发服务器用同一个主机名。
- store 属于 iframe 里的文档。每次 iframe 整页加载（导航、整页刷新、原生站点重载）之后，宿主页都要重新取 store 并重新订阅；热更新不会换掉它。
- 宿主页和页面之间的契约就是 store 在 `globalThis` 上的键名。改包名（#3）时这个键名要么不变，要么两边一起改。
- 两个文档各有一套全局对象，跨文档传递的对象不能用 `instanceof` 判断类型（数组用 `Array.isArray`）。
- 键盘转发要写明：工作台的快捷键在宿主页和 iframe 两边都监听；焦点在侧栏时属于页面的按键要显式派发进 iframe，派发的事件 `isTrusted` 为 false，不会触发浏览器默认行为。
- agent 在快照里看到的舞台内元素 ref 带 frame 前缀，Skill 里关于浏览器验证的说明要提到这一点。

## 实现说明（Ticket #17）

- **Vite 在开发服务器里提供宿主页。** 中间件返回 `<base>__dialstudio` 及其脚本和样式，只在插件启用时（Vite 版本安全）才提供；宿主页 HTML 在 `src/workbench/html.ts`，Next.js 和无打包器站点（#19）的代理提供同样的文件。
- **宿主页的脚本自带 React。** `dist/workbench/browser.js` 打包了 React 和侧栏用到的全部代码，不经过项目的打包器，也不依赖项目里的 React 版本。
- **侧栏沿用 DialKit 的组件。** 组件通过页面单例（`Symbol.for('dialkit.v2.DialStore')` 等，见 `src/workbench/protocol.ts`）取 store。宿主页在任何 store 代码运行之前，在这些键上放一个转发对象，把每次调用原样交给舞台里那一个 store 对象（仍是普通函数调用）。舞台每次整页加载后换成新的 store，并重新挂载侧栏；页面离开（`pagehide`）时先卸下侧栏。Save changes 用的 source writer 同样从舞台里取。
- **页面在舞台里不画浮动面板。** `DialRoot` 发现自己所在的 iframe 带 `data-dialstudio-stage` 时返回空；直接打开页面时照旧。
- **键盘。** 工作台快捷键（目前是 `Cmd/Ctrl+\` 收起与展开侧栏）在宿主页和舞台两边的 `window` 捕获阶段监听，按下和松开都先于页面截下。控件自己的快捷键（按住某键滚动或拖动）也在两边都监听：舞台每次整页加载后，宿主页在舞台的 `window` 上挂一套。焦点在宿主页、且没有被侧栏的控件或快捷键用掉的按键，以 `isTrusted` 为 false 的副本派发给舞台里的焦点元素。

## 实现说明（Ticket #19）

- **开发代理在 `src/proxy/`。** Next.js 由 `withDialKit`（`dialstudio/next`）在 `next dev` 的服务器进程里启动，端口与 Next 分开，优先沿用上次的端口（`node_modules/.cache/dialstudio/workbench.json`）；其余请求转发给 `next dev`（先试 127.0.0.1，再试 ::1），WebSocket 升级原样转发，所以 Next 的热更新照常。无打包器站点由 `dialstudio serve [<目录>]` 启动，代理自己当静态服务器，不提供以 `.` 开头的文件，也不提供目录之外的文件。
- **文件留存与 Vite 走同一套。** 写盘、冲突判断（`base`）和监视用的都是 `src/vite/subject-files.ts`；页面端是同一段桥接代码（`subjectBridgeCode`），Vite 下经 HMR 套接字，代理下经 HTTP：`POST /__dialstudio/write` 写入（逐个发送，保持顺序），`EventSource /__dialstudio/events` 接收改动。三种宿主写出的文件逐字相同（三个浏览器测试都对同一段文本断言）。
- **页面端怎么到页面里。** 代理把桥接脚本（带上当时磁盘上的全部 Subject 文件）内联插到每个经它返回的 HTML 页面的 `<head>` 开头，在页面自己的脚本之前运行，运行后把自己从 DOM 里移除，不影响 React 的水合。内联而不是外链，是为了别的网站不能用 `<script src>` 读到这些值。所以 Next.js 页面要从代理的端口打开才留存；直接开 `next dev` 的端口时值只在内存里。
- **只给本机。** 代理只监听回环地址（127.0.0.1 和同端口的 ::1，避免 `localhost` 解析到占着同端口的别的服务），拒绝 Host 不是回环名的请求（DNS 重绑定），写入只接受同源页面发来的 JSON。
- **宿主页等 store 出现。** Next.js 开发模式在舞台 `load` 之后才加载客户端代码块，那时 store 还不存在。宿主页因此在 `load` 后继续查找 store，找到再挂侧栏；3 秒后仍没有才显示"没有加载 Dialstudio"，并继续等，直到页面离开。
- **vanilla 页面在舞台里也不画浮动面板**，与 React 的 `DialRoot` 相同。

## 实现说明（Ticket #24）

- **播放条在宿主页里，时钟在页面里。** 页面的播放条 store 是页面单例（`Symbol.for('dialkit.v2.PlaybarStore')`，`src/playbar/store.ts`），由页面的 `requestAnimationFrame` 推进时间。宿主页不经转发对象，直接从舞台取它（页面可能只有播放条、没有 Subject），每次整页加载后重新取；页面在 `load` 之后才建 store 时，store 建成时在页面的 `window` 上派发 `dialstudio:playbar`。有时钟时播放条是舞台区域里、iframe 下方的一行，舞台相应变矮，页面视口随之变化 (with replay only there is no such row; see #58)。
- **播放条的按键是工作台快捷键。** 页面有可拖动的播放条时，空格、←、→ 和 `Cmd/Ctrl+\` 一样在两边的捕获阶段截下，页面收不到；按在控件上的除外（输入框、按钮、滑杆等，含侧栏和页面里的），那时按键仍归控件。只有重播的播放条不占按键。

## Implementation notes (Ticket #58)

- **No play bar with replay only.** The row below the stage appears only when the page has a clock; with replay only the stage fills the stage area. Replay is a ↺ button of the workbench's own in the sidebar's title bar (the row with the shown Subject's title and the toolbar), in `src/playbar/replay.ts`. The sidebar's components run in the host page, so the button gets, through a React context, the same play bar store the host page takes from the stage (directly, not through a forwarder, like the play bar), and follows it when the stage brings a new one. A page opened directly puts the same button in its floating panel's title bar (React and vanilla), on the page's own store; there is no replay-only floating bar any more.
- **Replay after a Transition change happens in the page's store.** The page's DialStore calls the play bar store's `replayAfterTransition()` when a change to a Transition value is done; it replays only with replay only. "Done" follows the undo history's notion of a step: changes while a control is in hand (`holdControl`) replay once on release, so nothing replays mid-drag; switching spring/easing or entering an easing curve is not held, so it replays at once. Undo and redo that put a Transition value back replay too; changes from a Subject's file (`dialstudio set`) do not. Being in the page, it covers the sidebar and the floating panel, React and vanilla, in one place.
- **Refusal unchanged.** Playback buttons a page declares for the sidebar (in code, in a Subject's file, via `dialstudio add`) are still refused as in #24; the title bar's replay belongs to the workbench, not a declared control.

## 实现说明（Ticket #16）

- **撤销栈在页面的 store 里。** 每个舞台文档一个 store，所以一个作品一个栈，作品里所有 Subject 共用，按发生顺序（`src/store/history.ts`）。它只记值，不记结构（Section、标签、移动、归档）。舞台整页加载（导航、整页刷新、原生站点重载）换了 store，栈随之清空；热更新不换 store，栈保留。不留存到任何地方。
- **一步是什么。** 控件在手里时（指针按下到松开，即 `holdControl`）的全部改动是一步：一次拖动、锁定的成对控件一次改两个值、点 reset 按钮。从 Subject 文件来的改动（agent 的 `dialstudio set`、手改文件、git checkout）一次一步：一条命令不管改了几个 Subject 都是一步。一条命令的文件是一个接一个写的，写入时间（mtime）相差不过几毫秒；下一条命令光启动 node 就要约 100ms。所以监视器报告文件改动时带上它的 mtime，页面把 mtime 相差不到 50ms、中间没有别的步骤压在上面的文件改动并成一步（`ONE_WRITE_MS`），不管监视器报告得多晚；紧接着跑的两条命令（`&&`）仍是两步。在同一个文本框里连续输入是一步，直到别的改动、撤销或重做插进来。其余改动（滑杆上按方向键、选颜色 token、选菜单项）各自一步。改完又回到原值的一步不记。拖动中途到来的文件改动单独一步，拖动仍是一步；拖动中途按 Cmd+Z 不起作用。整个 Subject 的重置和上游的版本（preset）切换不进栈。撤销与重做放回的值照常写进 Subject 文件，锁定的成对控件放回后仍相等。
- **按键。** Cmd+Z 撤销、Cmd+Shift+Z 重做（Windows/Linux 是 Ctrl，另有 Ctrl+Y），是工作台快捷键，焦点在侧栏和舞台都生效；焦点在文本框里时归文本框，它自己的撤销照常。直接打开页面（浮动面板）时没有这两个键。

## Implementation notes (Ticket #18)

- **The page declares its aspect on its own root element.** `data-dialstudio-aspect="3:4"` on the page's `<html>` (`STAGE_ASPECT_ATTRIBUTE`, `src/workbench/protocol.ts`) is the whole contract: the HTML can carry it with no script, and `useStageAspect` / `setStageAspect` write it (`src/workbench/aspect.ts`, latest declaration wins, taking one back restores the one before). An attribute rather than a page singleton like the play bar's store, because the host page can read it before any Dialstudio code in the page has run (a plain HTML page, a page whose code loads after `load`), and because it is the page's, not a Subject's value.
- **The host page follows it.** At each `load` of the stage the host page reads the attribute and watches it with a `MutationObserver` until `pagehide` (`followAspect` in `src/workbench/host.tsx`); it does not clear the aspect at `pagehide`, so a reload of the same page keeps its size while it loads. React writes the attribute in a layout effect, before the page's first paint.
- **The layout is CSS.** The iframe sits in a frame (`.dialstudio-stage-frame`, a size container) above the play bar; with an aspect the stage area carries `data-aspect` and `--dialstudio-stage-aspect` (width / height), and the iframe is `min(100cqw, 100cqh × aspect)` by `min(100cqh, 100cqw ÷ aspect)`, centred, on `--dialstudio-surround`, with `--dialstudio-stage-bg` on the iframe itself (`src/workbench/html.ts`). No script measures anything, so a new window size, a collapsed or wider sidebar or a play bar appearing re-lays it out in the same frame.
