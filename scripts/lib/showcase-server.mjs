// The showcase on a real Vite dev server, from a scratch copy, for the browser tests (#50). The copy sits two levels
// below the checkout with its own dist/ beside it (a copy, so a test may change dist/styles.css), so
// showcase/vite.config.ts finds ../dist and React, Motion and Vite resolve from the checkout's node_modules.
// The showcase's Subject files (showcase/dialstudio/works/) are copied too, so a test may change them: their
// structure from the working tree, their values from the last commit, never the user's uncommitted tuning (#93).
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { committedSubject, subjectText } from './committed-subject.mjs';

const root = path.resolve(import.meta.dirname, '../..');

/** A scratch copy of the showcase and dist/ of the checkout `from`. `works` is its `dialstudio/works/default`. */
export function copyShowcase({ from = root } = {}) {
  fs.mkdirSync(path.join(root, '.test-projects'), { recursive: true });
  const scratch = fs.mkdtempSync(path.join(root, '.test-projects', 'showcase-'));
  const showcase = path.join(scratch, 'showcase');
  fs.cpSync(path.join(from, 'showcase'), showcase, { recursive: true });
  fs.cpSync(path.join(from, 'dist'), path.join(scratch, 'dist'), { recursive: true });
  const works = path.join(from, 'showcase/dialstudio/works');
  for (const entry of fs.readdirSync(works, { recursive: true })) {
    if (!entry.endsWith('.json')) continue;
    fs.writeFileSync(path.join(showcase, 'dialstudio/works', entry), subjectText(committedSubject(path.join(works, entry), from)));
  }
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
