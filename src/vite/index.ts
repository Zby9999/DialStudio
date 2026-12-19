// mallestudio/vite: the Vite dev server half of DialKit. It keeps every Subject's current values
// in its file under `dialstudio/` (subject-files.ts), and, for Save changes, writes values tuned
// in the panel into the file that declares them. `vite build` gets only the current values (src/production).
//
// How the browser half reaches the page: a dev-only transform adds one import of
// the client to each project module (client environment only) that imports DialKit,
// so it arrives wherever DialKit does, including pages a framework renders on its own
// server (SvelteKit, Nuxt, Astro, React Router, TanStack Start, SolidStart), which
// never run `transformIndexHtml`. That hook stays for pages Vite serves itself, where
// DialKit may come from a classic script that no transform sees.
//
// Which files may be written, the save itself and the terminal lines are shared with the
// standalone writer (src/host/shared.ts). Particular to Vite: candidates come from the
// module graph, Vite's resolved output/cache/public dirs are excluded, and an import
// through one of Vite's `resolve.alias` entries resolves with Vite's own resolver.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import MagicString from 'magic-string';
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite';
import { createSourceHost, isLoopback, isObj, parseRequest, projectFiles, saveOffLine, saveOffReason, saveOnLine, saveRequest, type Logger, type Reply as SaveReply } from '../host';
import { APPLY_EVENT, RESULT_EVENT, classicClientCode, clientCode } from './client';
import { answerSubjectSync, createSubjectFiles, keepSubjectWrite, parseSubjectWrite } from './subject-files';
import { viteTiming } from './cover-source';
import { createStudioHost, type StudioHost } from './studio';
import { DEFAULT_WORK, SUBJECT_CHANGED_EVENT, SUBJECT_SNAPSHOT_EVENT, SUBJECT_SYNC_EVENT, SUBJECT_WRITE_EVENT } from '../writer/protocol';
import { WORKBENCH_FILES, workbenchHtml } from '../workbench/html';
import { PRODUCTION_VALUES_ENV, productionPayload } from '../production/payload';
import { WORKBENCH_PATH } from '../workbench/protocol';

/** The client's module id. The plugin adds it by itself; importing it by hand is only needed when DialKit is loaded from outside the project (node_modules, a CDN). */
export const SOURCE_WRITER_ID = 'virtual:dialkit/source-writer';
const RESOLVED_ID = '\0' + SOURCE_WRITER_ID;
const LOGGED = Symbol.for('dialkit.vite.logged');

export interface DialkitPluginOptions {
  /**
   * Save tuned values to source. On by default. `false` turns that feature off (DialKit shows Copy prompt only);
   * current values are still kept in `dialstudio/`. The `DIALKIT_SAVE` environment variable wins over this: `0`,
   * `false` or `off` turns it off for one developer without touching shared config.
   */
  save?: boolean;
  /**
   * Accept writes (current values and Save changes) from other machines. Off by default: with `vite --host`,
   * anything on the network can reach the dev server's socket, and a client that sends no Origin header needs no
   * token. Turn this on only on a network you trust.
   */
  allowRemote?: boolean;
}

export { isLoopback };

/** The first patched releases for GHSA-vg6x-rcgg-rjx6 (any site could connect to the HMR socket before them). */
export const MIN_VITE = '5.4.12 (5.x) or 6.0.9 and later';

/** Vite versions whose HMR socket has no token check: any website the developer visits could drive the writer. */
export function isVulnerableVite(version: string): boolean {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!m) return true;
  const [major, minor, patch] = m.slice(1).map(Number);
  if (major < 5) return true;
  if (major === 5) return minor < 4 || (minor === 4 && patch < 12);
  if (major === 6) return minor === 0 && patch < 9;
  return false;
}

// A DialKit entry in compiled module code: `from 'mallestudio'`, `import 'mallestudio/styles.css'`, `import('mallestudio/vanilla')`.
// A false positive (the text inside a string) only loads the client, which does nothing without DialKit.
const DIALKIT_IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*(['"])mallestudio(?:\/(?!vite\1)[^'"\s]*)?\1/;
const STYLE_OR_ASSET = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss|json|wasm)(?:$|\?)|[?&](?:raw|url|inline|worker_file|sharedworker)\b/;
const CLIENT_IMPORT = `import ${JSON.stringify(SOURCE_WRITER_ID)};`;

/**
 * Where the client import can go without changing what the module means: after a hashbang, leading comments and
 * the directive prologue ('use client', 'use strict'), which must stay first. Returns the offset and whether a
 * directive precedes it (then a `;` keeps an unterminated directive from running into the import).
 */
export function insertionPoint(code: string): { at: number; afterDirective: boolean } {
  let i = code.startsWith('#!') ? code.indexOf('\n') + 1 || code.length : 0;
  let at = i;
  let afterDirective = false;
  for (;;) {
    const ws = /[\s﻿]*/y;
    ws.lastIndex = i;
    ws.exec(code);
    i = ws.lastIndex;
    if (code.startsWith('//', i)) { const e = code.indexOf('\n', i); i = e < 0 ? code.length : e; continue; }
    if (code.startsWith('/*', i)) { const e = code.indexOf('*/', i + 2); if (e < 0) return { at, afterDirective }; i = e + 2; continue; }
    const directive = /(['"])(?:(?!\1)[^\\\n]|\\.)*\1[ \t]*(?:;|(?=\r?\n|\/\/|\/\*|$))/y;
    directive.lastIndex = i;
    const m = directive.exec(code);
    // A string followed by `.`/`(`/`+` is an expression statement, not a directive: stop there.
    if (!m) return { at, afterDirective };
    i = at = directive.lastIndex;
    afterDirective = true;
  }
}

type Graph = { fileToModulesMap: Map<string, unknown> };
type Resolver = { resolveId(id: string, importer?: string): Promise<{ id: string } | null> };
type Reply = SaveReply & { id: string };
/** The `ws` socket Vite hands to 'connection' listeners (Vite 5 through 8). */
type RawSocket = {
  readyState: number;
  send(data: string): void;
  on(event: 'message', listener: (raw: unknown) => void): void;
  once(event: 'close', listener: () => void): void;
};
type RawRequest = { socket?: { remoteAddress?: string } };

export function dialkit(options: DialkitPluginOptions = {}): Plugin[] {
  // Decided once the Vite version is known: no client and no handler on an unsafe server. One plugin instance can
  // serve more than one Vite server (Nuxt, Vitest), so everything else is read from the server or environment at hand.
  let enabled = false;
  // Save changes, on top of `enabled`.
  let saving = false;
  let studio: StudioHost | undefined;
  let base = '/';
  // HTML pages a server transformed: a classic inline <script> is in no module graph.
  const pages = new Set<string>();
  const cacheDirs = new Set<string>();
  // One line per process however many Vite servers this plugin instance serves.
  let stateLogged = false;
  const html: Plugin = {
    name: 'dialkit:html',
    apply: 'serve',
    transformIndexHtml(html, context) {
      if (!enabled) return;
      if (context.filename) pages.add(context.filename);
      const base = context.server?.config.base || '/';
      // First in <head>, so the writer is there before the app's own scripts run. Same URL as the transform's
      // import resolves to, so a page that gets both still runs the client once.
      const src = `${base.replace(/\/?$/, '/')}@id/__x00__${SOURCE_WRITER_ID}`;
      const module = { tag: 'script', attrs: { type: 'module', src }, injectTo: 'head-prepend' as const };
      if (studio && /<script\b(?![^>]*\btype\s*=\s*["']?module\b)/i.test(html)) {
        return [{ tag: 'script', children: classicClientCode(studio.defaults(), base), injectTo: 'head-prepend' }, module];
      }
      return [module];
    },
  };
  // Its own plugin with `enforce: 'post'`: after the framework plugins have compiled .svelte/.vue/.astro/JSX to JS,
  // and before Vite's import analysis (always last in dev), which resolves the bare id added here. A hook-level
  // `order: 'post'` would sort after import analysis and leave the id unresolved.
  const client: Plugin = {
    name: 'dialkit:client',
    apply: 'serve',
    enforce: 'post',
    transform(code, id, opts) {
      if (!enabled || id.startsWith('\0') || isServerSide(this, opts)) return null;
      const file = id.split('?')[0];
      if (/[\\/]node_modules[\\/]/.test(file) || STYLE_OR_ASSET.test(id) || [...cacheDirs].some((dir) => file.startsWith(dir + path.sep))) return null;
      if (!code.includes('dialkit') || code.includes(SOURCE_WRITER_ID) || !DIALKIT_IMPORT.test(code)) return null;
      // On the first line, after any prologue: no line moves, so stack traces and breakpoints stay put.
      const { at, afterDirective } = insertionPoint(code);
      const s = new MagicString(code);
      s.appendLeft(at, afterDirective && code[at - 1] !== ';' ? `;${CLIENT_IMPORT}` : CLIENT_IMPORT);
      return { code: s.toString(), map: s.generateMap({ hires: true, source: file, includeContent: true }) };
    },
  };
  return [
    {
      name: 'dialkit',
      apply: 'serve',
      // Pre: SvelteKit warns about every plugin with `transformIndexHtml` in its own configResolved.
      configResolved: {
        order: 'pre',
        async handler(resolved) {
          // SvelteKit renders every page itself and never runs the hook; drop it rather than be listed as unsupported.
          if (resolved.plugins.some((plugin) => plugin.name?.startsWith('vite-plugin-sveltekit'))) delete html.transformIndexHtml;
          const log = (level: 'info' | 'warn', line: string) => {
            // Once per plugin instance, and once per process: React Router loads the config (and the plugin) twice.
            const logged = ((globalThis as Record<symbol, Set<string> | undefined>)[LOGGED] ??= new Set());
            if (!stateLogged && !logged.has(line)) resolved.logger[level](line);
            stateLogged = true;
            logged.add(line);
          };
          const off = saveOffReason(options.save, 'dialkit({ save: false })');
          if (resolved.cacheDir) cacheDirs.add(path.resolve(resolved.root, resolved.cacheDir));
          // The running server's version: `this.meta.viteVersion` (Vite 7+), else the `vite` package this plugin
          // resolves. The token itself is checked on the resolved config too, since a linked or nested install can
          // resolve a different copy of `vite` than the one serving.
          const meta = (this as { meta?: { viteVersion?: string } } | undefined)?.meta;
          const version = meta?.viteVersion ?? (await import('vite')).version;
          const hasToken = typeof (resolved as { webSocketToken?: unknown }).webSocketToken === 'string';
          const skipToken = (resolved as { legacy?: { skipWebSocketTokenCheck?: boolean } }).legacy?.skipWebSocketTokenCheck === true;
          if (isVulnerableVite(version) || !hasToken) {
            const which = isVulnerableVite(version) ? `Vite ${version}` : 'this Vite server, which has no HMR token,';
            log('warn', saveOffLine(`${which} lets any website you visit connect to the dev server's HMR socket (GHSA-vg6x-rcgg-rjx6); update Vite to ${MIN_VITE}`));
          } else if (skipToken) {
            log('warn', saveOffLine('legacy.skipWebSocketTokenCheck is set, so any website you visit could connect to the dev server\'s HMR socket'));
          } else {
            enabled = true;
            saving = !off;
            base = resolved.base?.startsWith('/') ? resolved.base.replace(/\/?$/, '/') : '/';
            log('info', off ? saveOffLine(off) : saveOnLine(`the Vite dev server saves tuned values into source files under ${resolved.root}`));
          }
        },
      },
      resolveId(id) {
        return id === SOURCE_WRITER_ID ? RESOLVED_ID : null;
      },
      load(id, opts) {
        if (id !== RESOLVED_ID) return null;
        // Never runs on the server: an explicit import from shared code builds to nothing there. Read fresh each
        // time the module is loaded; a change to a Subject file invalidates it (see configureServer).
        return enabled && studio && !isServerSide(this, opts) ? clientCode({ save: saving, subjects: studio.defaults(), base }) : 'export {};';
      },
      configureServer(server) {
        // The workbench shares the plugin's rule: nothing is served on an unsafe Vite server.
        if (!enabled) return;
        let queue = Promise.resolve();
        const watchers = new Map<string, (file: string) => void>();
        const reportFile = (file: string) => watchers.get(path.dirname(path.resolve(file)))?.(file);
        for (const event of ['add', 'change', 'unlink'] as const) server.watcher.on(event, reportFile);
        const subjects = createStudioHost(server.config.root, (files, report) => {
          watchers.set(files.dir, report);
          server.watcher.add(files.dir);
          return () => { watchers.delete(files.dir); };
        }, (work, change) => {
          if (work === DEFAULT_WORK) invalidateClient(server);
          if (change) server.ws.send({ type: 'custom', event: SUBJECT_CHANGED_EVENT, data: { work, from: null, ...change } });
        });
        studio = subjects;
        server.httpServer?.once('close', subjects.close);
        serveWorkbench(server, subjects, base, options);
        // The raw socket, not `server.ws.on(APPLY_EVENT)`: from Vite 6 on, custom-event listeners get a client
        // wrapper without the socket, and the peer address is what decides whether a request is local.
        const ws = server.ws as unknown as { on(event: 'connection', listener: (socket: RawSocket, request: RawRequest) => void): void };
        ws.on('connection', (socket, request) => {
          socket.once('close', subjects.connect());
          const address = request?.socket?.remoteAddress;
          socket.on('message', (raw) => {
            let message: unknown;
            try {
              message = JSON.parse(String(raw));
            } catch {
              return;
            }
            if (!isObj(message) || message.type !== 'custom') return;
            if (message.event === SUBJECT_WRITE_EVENT) {
              writeSubject(server, subjects, message.data, address, options);
              return;
            }
            if (message.event === SUBJECT_SYNC_EVENT) {
              syncSubjects(server, subjects, message.data, address, options, socket);
              return;
            }
            if (message.event !== APPLY_EVENT || !saving) return;
            const reply = (payload: Reply) => {
              if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'custom', event: RESULT_EVENT, data: payload }));
            };
            queue = queue
              .then(() => handleSave(server, message.data, reply, address, options, pages))
              .catch((error) => server.config.logger.error(`[mallestudio] Save changes failed: ${error instanceof Error ? error.message : error}`));
          });
        });
      },
    },
    client,
    html,
    // An explicit import of the client id builds to an empty module. A build carries the current values of the
    // Subject files, and nothing else of them, for the production entries to read (Ticket #20, src/production).
    {
      name: 'dialkit:source-writer-build',
      apply: 'build',
      config(config) {
        const root = path.resolve(config.root ?? process.cwd());
        const payload = productionPayload(createSubjectFiles(root).read());
        return { define: { [`process.env.${PRODUCTION_VALUES_ENV}`]: JSON.stringify(payload) } };
      },
      resolveId(id) {
        return id === SOURCE_WRITER_ID ? RESOLVED_ID : null;
      },
      load(id) {
        return id === RESOLVED_ID ? 'export {};' : null;
      },
    },
  ];
}

export default dialkit;

async function handleSave(server: ViteDevServer, data: unknown, reply: (payload: Reply) => void, address: string | undefined, options: DialkitPluginOptions, pages: Set<string>): Promise<void> {
  const id = isObj(data) && typeof data.id === 'string' && data.id.length <= 64 ? data.id : null;
  if (!id) return;
  const config = server.config;
  if (!options.allowRemote && !isLoopback(address)) {
    const from = address ? `another machine (${address})` : 'an address the server could not determine';
    reply({ id, error: `the dev server only saves values sent from this computer; this request came from ${from}. To allow it on a trusted network, use dialkit({ allowRemote: true }).` });
    config.logger.warn(`[mallestudio] refused a save request from ${address ?? 'an unknown address'} (not this computer)`, { timestamp: true });
    return;
  }
  const request = parseRequest(isObj(data) ? data.request : undefined);
  if (typeof request === 'string') {
    reply({ id, error: `invalid request: ${request}` });
    return;
  }
  const logger: Logger = {
    info: (message) => config.logger.info(message, { timestamp: true }),
    warn: (message) => config.logger.warn(message, { timestamp: true }),
    error: (message) => config.logger.error(message, { timestamp: true }),
  };
  // The reply leaves in the same tick as the last write, before the watcher sees the change.
  const host = createViteHost(server, config, pages, await workspaceRootOf(config.root));
  reply({ id, ...(await saveRequest(request, host, logger, isObj(data) ? data.work : undefined)) });
}

/** Keep a Subject's file the page sent. Only from this computer, like Save changes. */
function writeSubject(server: ViteDevServer, studio: StudioHost, data: unknown, address: string | undefined, options: DialkitPluginOptions): void {
  const logger = server.config.logger;
  if (!options.allowRemote && !isLoopback(address)) {
    logger.warn(`[mallestudio] refused to write a Subject file for ${address ?? 'an unknown address'} (not this computer)`, { timestamp: true });
    return;
  }
  const files = studio.forMessage(data);
  if (!files) return;
  const write = parseSubjectWrite(data, files.work);
  if (typeof write === 'string') return;
  keepSubjectWrite(files, write, (change) => studio.publish(files.work, change), (message) => {
    logger.error(`[mallestudio] ${message}`, { timestamp: true });
  });
}

/**
 * A page's socket connected: send it every Subject file as it is now (issue #54), on that socket only, after the
 * page's earlier writes and their confirmations. Only to this computer, like the writes.
 */
function syncSubjects(server: ViteDevServer, studio: StudioHost, data: unknown, address: string | undefined, options: DialkitPluginOptions, socket: RawSocket): void {
  const logger = server.config.logger;
  if (!options.allowRemote && !isLoopback(address)) {
    logger.warn(`[mallestudio] refused to send the Subject files to ${address ?? 'an unknown address'} (not this computer)`, { timestamp: true });
    return;
  }
  const files = studio.forMessage(data);
  if (!files) return;
  answerSubjectSync(files, data, (snapshot) => {
    if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'custom', event: SUBJECT_SNAPSHOT_EVENT, data: snapshot }));
  }, (message) => {
    logger.error(`[mallestudio] ${message}`, { timestamp: true });
  });
}

declare const __dirname: string | undefined;
/** Where this file is in dist/, in either module format. */
const distDir = () => path.resolve(typeof __dirname === 'string' ? __dirname : path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The workbench (docs/adr/0004): its host page at <base>__dialstudio and the files it loads, from this package's
 * dist/. Everything else, the page in the stage included, is the dev server's as before, so both are one origin.
 */
function serveWorkbench(server: ViteDevServer, studio: StudioHost, base: string, options: DialkitPluginOptions): void {
  const prefix = base + WORKBENCH_PATH;
  const files = WORKBENCH_FILES;
  server.middlewares.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost');
    const send = (type: string, body: string | Buffer) => {
      res.statusCode = 200;
      res.setHeader('Content-Type', `${type}; charset=utf-8`);
      res.setHeader('Cache-Control', 'no-cache');
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (pathname === prefix || pathname === prefix + '/') {
      send('text/html', workbenchHtml(base));
      return;
    }
    if (!pathname.startsWith(prefix + '/')) {
      if (pathname.startsWith(base) && (options.allowRemote || isLoopback(req.socket.remoteAddress))) {
        const relative = pathname.slice(base.length);
        viteTiming(relative || '/', server).then(timing => {
          if (res.destroyed) return;
          if (timing) res.setHeader('Server-Timing', timing);
          if (req.method === 'HEAD' && req.headers['x-dialstudio-check']) res.writeHead(204).end();
          else next();
        }).catch(next);
        return;
      }
      return next();
    }
    const name = pathname.slice(prefix.length + 1);
    // An initial snapshot is subject to the same peer check as a socket sync.
    if (name.startsWith('subjects/') && !options.allowRemote && !isLoopback(req.socket.remoteAddress)) {
      res.writeHead(403).end();
      return;
    }
    if (studio.serve(name, req.method, res, { selected: searchParams.has('work'), only: searchParams.get('only') })) return;
    const entry = Object.hasOwn(files, name) ? files[name] : undefined;
    if (!entry) {
      res.statusCode = 404;
      res.end();
      return;
    }
    readFile(path.join(distDir(), entry[0])).then((body) => send(entry[1], body), (error) => {
      server.config.logger.error(`[mallestudio] couldn't serve the workbench's ${entry[0]}: ${error instanceof Error ? error.message : error}`, { timestamp: true });
      res.statusCode = 500;
      res.end();
    });
  });
  // Next to Vite's own Local/Network lines.
  const printUrls = server.printUrls.bind(server);
  server.printUrls = () => {
    printUrls();
    for (const url of server.resolvedUrls?.local ?? []) {
      server.config.logger.info(`  ➜  Workbench: ${new URL(WORKBENCH_PATH, url).href}`);
    }
  };
}

/** Drop the served client module, so the next page load embeds the Subject files as they are now. */
function invalidateClient(server: ViteDevServer): void {
  for (const graph of moduleGraphs(server) as unknown as { getModuleById?(id: string): unknown; invalidateModule?(mod: unknown): void }[]) {
    const mod = graph.getModuleById?.(RESOLVED_ID);
    if (mod) graph.invalidateModule?.(mod);
  }
}

async function workspaceRootOf(root: string): Promise<string | null> {
  try {
    const { searchForWorkspaceRoot } = await import('vite');
    return searchForWorkspaceRoot(root);
  } catch {
    return null;
  }
}

// ---------- the Vite host: the module graph, never paths from the page ----------

function createViteHost(server: ViteDevServer, config: ResolvedConfig, pages: Set<string>, workspaceRoot: string | null) {
  // The project root, and the workspace (or package) root above it: a framework's Vite root can be a source folder
  // (Nuxt's app/), and a monorepo app imports its panels from sibling packages. Both still come only from the graph.
  const files = projectFiles({
    root: config.root,
    extraRoots: [workspaceRoot],
    exclude: [config.build?.outDir, config.cacheDir, config.publicDir],
  });
  const graphFiles = () => moduleGraphs(server).flatMap((graph) => [...graph.fileToModulesMap.keys()]);
  // Vite can still have the previous answer cached until its watcher sees
  // a new file. Remember missing files that would change the resolution.
  const missing = new Map<string, string[]>();
  const extensions = config.resolve.extensions ?? [];
  async function resolve(specifier: string, importer: string) {
    // Relative and root-relative imports as Vite resolves them; a bare specifier only through one of Vite's own
    // aliases (`@/`, `~/`, `$lib`), so resolving a package never reaches the dependency optimizer.
    if (!/^[./]/.test(specifier) && !matchesAlias(config, specifier)) return null;
    const resolved = await resolver(server).resolveId(specifier, importer);
    return resolved?.id.split('?')[0] ?? null;
  }
  return createSourceHost(files, {
    candidates: () => [...pages, ...graphFiles()],
    unsupported: graphFiles,
    async resolve(specifier, importer) {
      const target = await resolve(specifier, importer);
      if (target && files.isProjectFile(target)) {
        const candidates = earlierCandidates(specifier, target, extensions);
        const absent = candidates.filter(file => !files.isProjectFile(file, true));
        if (absent.length) missing.set(target, [...missing.get(target) ?? [], ...absent]);
      }
      return target;
    },
    checkImports(imports) {
      for (const { target, verify } of imports) {
        const earlier = target && missing.get(target)?.find(file => files.isProjectFile(file, true));
        if (earlier) verify(earlier);
      }
    },
    async checkAsyncImports(imports) {
      for (const { specifier, importer, verify } of imports) verify(await resolve(specifier, importer));
    },
  });
}

/** For ./config, Vite tries config.* before config/index.*. Within
 * either group only extensions ahead of the selected file can replace it. */
function earlierCandidates(specifier: string, target: string, extensions: readonly string[]): string[] {
  const ext = path.extname(target);
  const index = extensions.indexOf(ext);
  const name = path.basename(specifier.split(/[?#]/)[0]);
  if (index < 0 || name.endsWith(ext)) return [];
  const stem = target.slice(0, -ext.length);
  const earlier = extensions.slice(0, index).map(suffix => stem + suffix);
  if (path.basename(stem) === 'index' && name !== 'index') {
    return [...extensions.map(suffix => path.dirname(stem) + suffix), ...earlier];
  }
  return earlier;
}

type AliasEntry = { find: string | RegExp };

/** `specifier` is rewritten by one of the resolved config's `resolve.alias` entries (Vite normalizes them to a list). */
function matchesAlias(config: ResolvedConfig, specifier: string): boolean {
  const alias = (config.resolve as { alias?: unknown } | undefined)?.alias;
  const entries: AliasEntry[] = Array.isArray(alias) ? alias : isObj(alias) ? Object.keys(alias).map((find) => ({ find })) : [];
  return entries.some(({ find }) => {
    if (find instanceof RegExp) {
      find.lastIndex = 0;
      return find.test(specifier);
    }
    return typeof find === 'string' && (specifier === find || specifier.startsWith(find.endsWith('/') ? find : find + '/'));
  });
}

// Vite 6+ keeps a graph per environment; Vite 5 has the one `server.moduleGraph`.
function moduleGraphs(server: ViteDevServer): Graph[] {
  const environments = (server as { environments?: Record<string, { moduleGraph?: Graph }> }).environments;
  if (environments) {
    const graphs = Object.values(environments).map((environment) => environment.moduleGraph).filter((graph): graph is Graph => !!graph);
    if (graphs.length) return graphs;
  }
  return [server.moduleGraph as unknown as Graph];
}

/** SSR, or any environment that runs on the server (Vite 6+ environments; Vite 5 passes `ssr`). */
function isServerSide(context: unknown, opts: { ssr?: boolean } | undefined): boolean {
  if (opts?.ssr) return true;
  const environment = (context as { environment?: { config?: { consumer?: string } } } | undefined)?.environment;
  return !!environment && environment.config?.consumer !== 'client';
}

function resolver(server: ViteDevServer): Resolver {
  const environments = (server as { environments?: Record<string, { pluginContainer?: Resolver }> }).environments;
  return environments?.client?.pluginContainer ?? (server.pluginContainer as unknown as Resolver);
}
