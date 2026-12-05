# 当前值只存在旁路 JSON 文件里

每个作品的当前值存在提交进 git 的旁路 JSON 文件里，这是当前值唯一的存放处；代码里的字面量只表示默认值。每次改动自动留存，上游的 localStorage 持久化整个删除。

用户在上游遇到的问题都出在"值有两个来源"上：localStorage 里的值盖住代码里的默认值，agent 改了代码不生效，或者 agent 一改值就丢。agent 也够不着 localStorage，只能绕路让用户复制粘贴。

## Considered Options

- **把上游的手动写回源码改成自动**：能白用上游约 2450 行 AST 写回代码，代码里永远是真实值。放弃的原因：同一画面的多个作品各有一套值，在源码里没处存；代码里的值永远等于当前值，"默认值"就失去了来源；每次拖动都改源码会引发热更新回环；动态写法的配置写不回去。
- **保留 localStorage**：agent 无法访问，正是现状的问题。

## Consequences

上游的 AST 写回保留，但只用于"保存"（把当前值定为新的默认值）这一个显式操作。生产构建需要读取 JSON 才能得到当前值。

## Implementation notes (Ticket #20)

- **Bundled builds put the values in at build time.** `dialstudio/vite` (in `vite build`) and `withDialKit` (in `next build`) read the work's Subject files when the build starts and define `process.env.DIALSTUDIO_VALUES` as one JSON string of each file's `values` and `defaults` (`src/production/payload.ts`); structure and `declared` stay behind. Read at run time instead, a deployed page would need the files served next to it and a request before its first render; built in, the first render (server-rendered HTML included) already has the current values, and a change to a file needs a new build, like any other change to the site.
- **Production code is a separate entry.** `dialstudio` and `dialstudio/vanilla` have a `production` export condition (`dist/production/`, `src/production/`): the same hooks and stores, with development-only modules swapped for stand-ins at build time (`src/env.ts` → always production, the label check → nothing, the floating play bar → none) and every component that draws the workbench rendering nothing. `dialstudio/styles.css` resolves to an empty stylesheet. A runtime switch (`productionEnabled`) could not do this: the bundler keeps code a runtime value might reach. The store reads the values through the same `SubjectFileBridge` key as in development, a read-only one (`src/production/values.ts`), so reconciliation (#6) is the same code.
- **Sites without a bundler read the files at run time.** There is no build, so the vendored browser build is the same file in development and production; it tells them apart by whether a dev server (`dialstudio serve`) put its bridge in the page before it loaded (`src/vanilla/browser-env.ts`). Without one it draws no panel or play bar and reads `dialstudio/works/default/<id>.json` from the site, synchronously when the Subject is created, so the first values drawn are the current ones (`src/vanilla/browser.ts`).
- **First render.** `useDialKit` shows a Subject's values from its first render (`DialStore.getInitialValues`), not only after the effect that registers it. On the server only in production: in development the server has no Subject files, so hydration starts from the defaults the server rendered.

## Implementation notes (Ticket #54)

- **A page catches up when its change channel connects.** The page reads the Subject files when it loads (embedded in Vite's client module, inlined by the dev proxy), but hears about changes only once its channel is connected (Vite's HMR socket, the proxy's EventSource). A file changed in between (`dialstudio set` just before the page opened) used to stay stale in that page until the next reload. Now the page's bridge (`subjectBridgeCode` in `src/vite/client.ts`, shared by every host) sends `dialstudio:subject-sync` `{ work, from }` each time its channel connects (once on Vite, whose client sends it as soon as the socket opens; on every EventSource open with the proxy, reconnects included), and the server answers `dialstudio:subject-snapshot` `{ work, to, files }` with every Subject file as it is now (`{ text, writtenAt }` by Subject). Vite answers on the asking socket only; the proxy's EventSource carries no page id, so the answer goes to every page and only the one named by `to` takes it.
- **The disk wins, the page's own changes stay.** Each file in the answer that differs from what the page knows is taken exactly like a change made elsewhere, through the same merge as #5: the page's changes not yet on disk are laid over it and written again; a Subject missing from the answer has no file any more, while one whose file is there but not readable as a Subject file (half-saved by an editor) is left as the page has it, as the watcher waits for the next save. So a value the page changed while not connected is not taken back to the file's older value.
- **Never older than the page.** The server reads the files on the same queue as the writes (`SubjectFiles.snapshot`), after every write the page sent before asking (both transports keep the page's messages in order), and sends the answer on the channel that carries those writes' confirmations. Reading for an answer does not touch what the server knows of the files, so the watcher still tells the other pages about the change.
