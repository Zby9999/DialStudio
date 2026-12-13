// Tie the browser's Resource Timing entries to files the development host
// actually served. ctime also changes on a same-size edit with restored mtime.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ViteDevServer } from 'vite';

export function sourceTiming(file: string, transformed = 0) {
  const { dev, ino, size, mtimeNs, ctimeNs } = fs.statSync(file, { bigint: true });
  const digest = createHash('sha256').update([dev, ino, size, mtimeNs, ctimeNs].join(':'));
  if (transformed) digest.update(':' + transformed);
  return 'dialstudio;desc=' + digest.digest('hex');
}

// The graph acquires inlined inputs during the first transform. Its first
// validation establishes their baseline for the lifetime of this Vite server.
const inputs = new WeakMap<object, { stamps: string; generation: number }>();

// Vite transforms a JS-imported stylesheet as a module. If the file has
// changed but that transform is still live, let Vite invalidate the module
// and its importers together. A disabled or missed watch falls back to the
// explicit invalidation below.
function waitForChange(server: ViteDevServer, file: string) {
  return new Promise<void>(resolve => {
    function finish() {
      clearTimeout(timeout);
      server.watcher.off('change', changed);
      resolve();
    }
    function changed(name: string) {
      if (path.resolve(name) === file) setImmediate(finish);
    }
    const timeout = setTimeout(finish, 500);
    server.watcher.on('change', changed);
  });
}

// Only identify ordinary local Vite files under the configured roots.
// Virtual routes without a known backing file stay uncached.
export async function viteTiming(pathname: string, server: ViteDevServer, canWait = true): Promise<string | undefined> {
  try {
    const parts = decodeURIComponent(pathname).split('/').filter(Boolean);
    // Optimized imports can be served via /@fs/ from a workspace cache.
    // Resolve only the configured optimizer directory, never an arbitrary
    // absolute URL. Clients check these by basename under the normal route.
    const deps = path.join(server.config.cacheDir, 'deps');
    const name = parts.at(-1);
    if (name && /^[\w.-]+\.js$/.test(name) && !name.startsWith('.') &&
        (parts.slice(0, -1).join('/') === 'node_modules/.vite/deps' ||
        (parts[0] === '@fs' && parts.slice(1, -1).join('/') === deps.replaceAll(path.sep, '/').replace(/^\//, '')))) {
      const file = path.join(deps, name);
      if (fs.realpathSync(file) === path.join(fs.realpathSync(deps), name)) return sourceTiming(file);
      return;
    }
    if (parts.some(part => part.startsWith('.') || part.includes('\\'))) return;
    if (pathname.endsWith('/')) parts.push('index.html');
    for (const root of [server.config.publicDir, server.config.root]) {
      if (!root) continue;
      const file = path.join(root, ...parts);
      if (!fs.existsSync(file)) continue;
      const inside = fs.realpathSync(root) + path.sep;
      if (!fs.realpathSync(file).startsWith(inside) || !fs.statSync(file).isFile()) return;
      // Vite can inline a dependency (for example a CSS @import). Its
      // change invalidates the importer without modifying the parent file.
      let transformed = 0;
      const modules = server.moduleGraph.getModulesByFile(file.split(path.sep).join('/'));
      for (const mod of modules ?? []) {
        const stamps = [sourceTiming(file)];
        for (const dep of mod.importedModules) {
          if (dep.id || !dep.file) continue; // File-only plugin dependencies.
          if (!fs.realpathSync(dep.file).startsWith(inside)) return;
          stamps.push(sourceTiming(dep.file));
        }
        const current = stamps.join(',');
        const previous = inputs.get(mod);
        // A transform can change without touching any previously loaded
        // file (for example, adding a match to import.meta.glob). Preserve
        // Vite's invalidations except for inlined CSS, checked directly.
        // Vite rebuilds inline module proxies on every HTML request even
        // with unchanged source. Only hot updates matter for those proxies.
        const invalidated = mod.url.includes('?html-proxy') ? mod.lastHMRTimestamp || 0
          : Math.max(mod.lastInvalidationTimestamp || 0, mod.lastHMRTimestamp || 0);
        const inlineCSS = mod.type === 'css' && stamps.length > 1;
        let generation = inlineCSS && previous ? previous.generation : invalidated;
        if (!previous && !mod.transformResult && !generation) continue;
        if (previous && previous.stamps !== current) {
          if (canWait && file.endsWith('.css') && !inlineCSS && mod.transformResult && previous.generation === invalidated) {
            await waitForChange(server, file);
            return viteTiming(pathname, server, false);
          }
          // A reopen can beat the watcher. Drop the stale transform, but
          // don't count the later watcher notification as a second edit.
          if (mod.transformResult) server.moduleGraph.invalidateModule(mod);
          generation = inlineCSS ? generation + 1 : Math.max(generation, mod.lastInvalidationTimestamp || 0);
        }
        inputs.set(mod, { stamps: current, generation });
        transformed += generation;
      }
      return sourceTiming(file, transformed);
    }
  } catch { /* A source disappeared or is outside the development host. */ }
}
