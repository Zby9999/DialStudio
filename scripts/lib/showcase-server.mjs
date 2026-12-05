// The showcase on a real Vite dev server, from a scratch copy, for the browser tests (#50). The copy sits two levels
// below the checkout with its own dist/ beside it (a copy, so a test may change dist/styles.css), so
// showcase/vite.config.ts finds ../dist and React, Motion and Vite resolve from the checkout's node_modules.
// Current values the showcase keeps (showcase/dialstudio/) are copied too, except the ones git ignores.
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const root = path.resolve(import.meta.dirname, '../..');

/** A scratch copy of the showcase and dist/. `works` is its `dialstudio/works/default`. */
export function copyShowcase() {
  fs.mkdirSync(path.join(root, '.test-projects'), { recursive: true });
  const scratch = fs.mkdtempSync(path.join(root, '.test-projects', 'showcase-'));
  const showcase = path.join(scratch, 'showcase');
  const kept = new Set(['dialstudio', 'dialstudio/works', 'dialstudio/works/default', 'dialstudio/works/default/appearance.json']);
  fs.cpSync(path.join(root, 'showcase'), showcase, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(path.join(root, 'showcase'), src).split(path.sep).join('/');
      return !rel.startsWith('dialstudio') || kept.has(rel);
    },
  });
  fs.cpSync(path.join(root, 'dist'), path.join(scratch, 'dist'), { recursive: true });
  return { scratch, showcase, works: path.join(showcase, 'dialstudio/works/default'), dist: path.join(scratch, 'dist') };
}

/** Serve a copy made by copyShowcase. Resolves to { origin, close }. */
export async function serveShowcase(copy) {
  const server = await createServer({
    configFile: path.join(copy.showcase, 'vite.config.ts'),
    logLevel: 'error',
    clearScreen: false,
    server: { host: '127.0.0.1', port: 0, strictPort: false },
  });
  await server.listen();
  return { origin: server.resolvedUrls.local[0].replace(/\/$/, ''), close: () => server.close() };
}
