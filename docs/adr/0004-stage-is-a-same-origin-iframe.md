# 舞台是同源 iframe，宿主页由开发代理提供

工作台是宿主文档，被调节的页面运行在其中的同源 iframe 里，iframe 就是舞台。宿主页由 Dialstudio 的开发代理提供：代理在 `/__dialstudio` 返回宿主页，其余请求（包括 HMR 用的 WebSocket）原样转发给项目自己的开发服务器或静态服务器，所以浏览器看到的宿主和页面同源。宿主通过 `iframe.contentWindow[Symbol.for('dialkit.v2.DialStore')]` 直接拿到页面里那一个 store 对象，读写和订阅都是普通函数调用，不经过跨文档消息。

选 iframe 是因为舞台必须是页面的真实视口：页面里按视口尺寸、固定定位、断点和滚动写的东西，只有在 iframe 里才会以舞台而不是整个窗口为准。技术验证证明这条路在三种宿主上都走得通，没有需要绕开的障碍。

## 验证

一次性验证在三个副本上进行，原项目只读取、未改动：一个真实 Next.js 项目的副本（Next 16，Turbopack）、仓库自带的 `example/` 的副本（Vite 5）、一个无打包器的原生 JS 小站的副本（用 vendored 的 DialKit 浏览器构建，`python -m http.server` 提供）。宿主页是一个最小页面：左侧一栏，右侧 iframe。浏览器检查全部用无头 Chromium（Playwright 1.60）。三种宿主结果一致：

- **宿主页如何提供**：开发代理可行，对项目零改动。Next.js 和 Vite 的热更新 WebSocket 经代理转发后正常连接。另试了把宿主页作为静态文件放进 Next.js 的 `public/`，也可行，但见 Considered Options。
- **热更新**：Vite 改一个组件、Next.js 改一个服务端组件，舞台都原地更新，iframe 没有整页刷新；宿主的状态、页面的状态和 store 对象都保持不变。原生站点没有热更新，只重载 iframe 时宿主不受影响，重载后宿主重新拿到新的 store。
- **键盘**：宿主直接在 `iframe.contentWindow` 上监听 `keydown`。焦点在舞台里按空格、Cmd+Z，宿主都收到了；焦点在侧栏时，宿主可以把按键重新派发进 iframe，页面自己的监听收到了。
- **agent 的浏览器工具**：Playwright MCP 使用的 AI 快照（`page.ariaSnapshot({ mode: 'ai' })`）包含 iframe 内的完整无障碍树，iframe 里的元素带 `f1e…` 形式的 ref，可以从顶层页面直接按 ref 定位和点击，点击生效。在那个 Next.js 副本上，按 ref 点击页面内按钮会超时，但同一个页面不放进 iframe、直接打开也一样超时，原因在页面本身而不在 iframe；用坐标点击两种情况下都生效。
- **store**：宿主拿到的对象与页面里的是同一个（`===`）。`Symbol.for` 的注册表在同源的两个文档间共享。宿主写入的值页面立刻读到，页面写入的值宿主的订阅立刻收到。

## Considered Options

- **外壳包住页面，不用 iframe**：工作台注入页面自身的文档，侧栏挤压页面。放弃的原因：页面的视口单位、`position: fixed`、媒体查询和滚动仍以整个窗口为准，侧栏挤入后它们就错了，这正是 Spec 要解决的"面板挡住页面"。iframe 方案没有遇到需要退回它的问题。
- **宿主页作为文件放进项目**（Next.js 和 Vite 的 `public/`，原生站点的根目录）：验证可行，但这个文件会进生产构建，需要每种宿主各自排除，而且三种宿主放的位置各不相同。
- **为每种框架写插件或路由来提供宿主页**：可行，但要分别维护 Next.js、Vite 和原生站点三套接入，而代理一套就覆盖了三种。

## Consequences

- 只支持同源。宿主和页面必须经过同一个代理地址打开；Next.js 的 `allowedDevOrigins` 这类按主机名放行的检查，代理要和开发服务器用同一个主机名。
- store 属于 iframe 里的文档。每次 iframe 整页加载（导航、整页刷新、原生站点重载）之后，宿主都要重新取 store 并重新订阅；热更新不会换掉它。
- 宿主和页面之间的契约就是 store 在 `globalThis` 上的键名。改包名（#3）时这个键名要么保持不变，要么宿主和页面一起改，不能让两边用不同版本的键。
- 键盘转发要写明：工作台的快捷键在宿主和 iframe 两边都监听，焦点在侧栏时属于页面的按键要显式派发进 iframe。
- agent 在快照里看到的舞台内元素 ref 带 frame 前缀，Skill 里关于浏览器验证的说明要提到这一点。
