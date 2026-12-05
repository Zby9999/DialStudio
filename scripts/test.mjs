// npm test: the one entry point for every test in the repo.
// Builds the package, builds the browser fixtures, serves them on a free local port for the
// duration of the run, then runs each test script in turn. Browsers run headless.
// Set DIALKIT_SKIP_BUILD=1 to reuse an existing dist/.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const fixtures = join(root, '.toolbar-fixtures');
// Every scripts/test-*.mjs, so a new test script joins the suite without editing this file.
const TESTS = (await readdir(join(root, 'scripts')))
  .filter((name) => /^test-.+\.mjs$/.test(name))
  .sort()
  .map((name) => `scripts/${name}`);

// Async, so the fixture server below keeps answering while a test runs.
function run(label, command, args, env = {}) {
  console.log(`\n▶ ${label}`);
  const child = spawn(command, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  return new Promise((ok) => {
    child.on('exit', (code) => ok(code === 0));
    child.on('error', () => ok(false));
  });
}

if (!process.env.DIALKIT_SKIP_BUILD && !await run('build', 'npm', ['run', 'build'])) process.exit(1);
if (!await run('browser fixtures', process.execPath, ['scripts/build-toolbar-fixtures.mjs'], { DIALKIT_FIXTURE_DIR: fixtures })) process.exit(1);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = join(fixtures, path);
  if (!file.startsWith(fixtures)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}`;

const failed = [];
for (const test of TESTS) {
  if (!await run(test, process.execPath, [test], { DIALKIT_FIXTURE_URL: url })) failed.push(test);
}
server.close();
console.log(failed.length ? `\n✗ ${failed.length} of ${TESTS.length} failed: ${failed.join(', ')}` : `\n✓ all ${TESTS.length} test scripts passed`);
process.exit(failed.length ? 1 : 0);
