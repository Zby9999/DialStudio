// mallestudio/next: Dialstudio for Next.js. `export default withDialKit(nextConfig)` in next.config,
// with `next dev`, starts
//   - the dev proxy (src/proxy, docs/adr/0004): the workbench at http://localhost:<port>/__dialstudio
//     and the Subject files under `dialstudio/`; it forwards everything else to `next dev`, so open the
//     page through it for current values to be kept;
//   - DialKit's source writer for Save changes, and tells the browser bundle how to reach it.
// `next build` gets the current values in `env` (src/production); `next start` and any other command get the config
// untouched.
//
// How Next loads the config (checked in Next 15.5 and 16.5):
//   - `next dev` 15: once in the CLI process, then in the forked server process
//     (start-server.js, NEXT_PRIVATE_WORKER=1); 16: only in the server process, twice.
//     On exit Next 15 also loads it in a detached telemetry-flush process.
//   - `next build`: in the CLI process and in build workers, all with phase-production-build.
// So the writer starts only in the dev server process, once per process (a global). Its
// address is reused across restarts (see ../writer/state.ts). Next's own bundlers (Turbopack
// and webpack) inline `env`, so no bundler plugin is needed.
import path from 'node:path';
import { PRODUCTION_VALUES_ENV, productionPayload } from '../production/payload';
import { createSubjectFiles } from '../vite/subject-files';
import { WRITER_ENV, saveOffLine, saveOnLine, startSavedDevProxy, startSavedWriter, type DevProxy, type Writer } from '../host';

const PHASE_DEVELOPMENT_SERVER = 'phase-development-server';
const PHASE_PRODUCTION_BUILD = 'phase-production-build';
const SINGLETON = Symbol.for('dialkit.next.writer');
const PROXY = Symbol.for('dialstudio.next.proxy');

export interface WithDialKitOptions {
  /** Project root: its `dialstudio/` folder holds the Subject files, and the writer may write under it. Default: the directory `next` runs in. */
  root?: string;
  /** Fixed port for the writer. Default: the one this project used last, else a free one. */
  port?: number;
  /**
   * `false`: no writer, no port, nothing added to the config; the panel offers Copy prompt only. Default true.
   * DIALKIT_SAVE=0|false|off in the environment wins over this option, so one developer can turn it off alone.
   */
  save?: boolean;
  /** Fixed port for the workbench (the dev proxy). Default: the one this project used last, else a free one. */
  workbenchPort?: number;
}

type AnyConfig = Record<string, unknown> & { env?: Record<string, string | undefined> };
type ConfigContext = { defaultConfig?: unknown; [key: string]: unknown };
type ConfigInput<C> = C | Promise<C> | ((phase: string, context: ConfigContext) => C | Promise<C>);

/** True in the process that serves `next dev` (and compiles the bundles), not in Next's CLI or helper processes. */
function isDevServerProcess(): boolean {
  if (process.env.NEXT_PRIVATE_WORKER === '1') return true;
  return /[\\/]start-server\.js$/.test(process.argv[1] ?? '');
}

function startOnce(options: WithDialKitOptions): Promise<Writer | null> {
  const g = globalThis as Record<symbol, Promise<Writer | null> | undefined>;
  return (g[SINGLETON] ??= (async () => {
    const root = path.resolve(options.root ?? process.cwd());
    const writer = await startSavedWriter({ root, port: options.port, save: options.save, saveOptionName: 'withDialKit(config, { save: false })' });
    if (!writer) return null;
    console.log(saveOnLine(`source writer at http://127.0.0.1:${writer.port} for ${root}`));
    return writer;
  })().catch((error) => {
    console.warn(saveOffLine(`could not start the source writer: ${error instanceof Error ? error.message : error}`));
    return null;
  }));
}

/** The port `next dev` serves on: Next puts it in the server process's environment. */
function nextPort(): number {
  const port = Number(process.env.PORT);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : 3000;
}

function startProxyOnce(options: WithDialKitOptions): Promise<DevProxy | null> {
  const g = globalThis as Record<symbol, Promise<DevProxy | null> | undefined>;
  return (g[PROXY] ??= (async () => {
    const root = path.resolve(options.root ?? process.cwd());
    const proxy = await startSavedDevProxy({ root, port: options.workbenchPort, target: { port: nextPort() } });
    console.log(`[mallestudio] Workbench: ${proxy.workbench} (current values are kept in ${path.join(root, 'dialstudio')} for pages opened through ${proxy.origin})`);
    return proxy;
  })().catch((error) => {
    console.warn(`[mallestudio] could not start the workbench: ${error instanceof Error ? error.message : error}`);
    return null;
  }));
}

/**
 * Wrap the exported Next config: `export default withDialKit(nextConfig)`. Accepts a config object, a promise of
 * one, or a config function (phase, context) => config, and returns a config function.
 */
export function withDialKit<C extends object>(config: ConfigInput<C> = {} as C, options: WithDialKitOptions = {}) {
  return async (phase: string, context: ConfigContext): Promise<C> => {
    const base = (typeof config === 'function' ? await (config as (phase: string, context: ConfigContext) => C | Promise<C>)(phase, context) : await config) as C & AnyConfig;
    // A production build carries the current values of the Subject files, and nothing else of them, for the
    // production entry to read (Ticket #20, src/production): Next inlines `env` in every bundle.
    if (phase === PHASE_PRODUCTION_BUILD) {
      const root = path.resolve(options.root ?? process.cwd());
      return { ...base, env: { ...base.env, [PRODUCTION_VALUES_ENV]: productionPayload(createSubjectFiles(root).read()) } };
    }
    if (phase !== PHASE_DEVELOPMENT_SERVER || !isDevServerProcess()) return base;
    // Current values are kept whether or not Save changes is on (docs/adr/0002).
    await startProxyOnce(options);
    const writer = await startOnce(options);
    if (!writer) return base;
    return { ...base, env: { ...base.env, [WRITER_ENV]: writer.config } };
  };
}

export default withDialKit;
