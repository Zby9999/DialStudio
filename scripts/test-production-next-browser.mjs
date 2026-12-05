// Run after npm run build. Production carries only current values (Ticket #20), for Next.js: the fixture of
// test-next-host-browser.mjs (withDialKit in next.config), built with `next build` (Turbopack) and run with
// `next start`. The browser bundles hold none of the workbench's code, the page shows the current values in its
// Subject file, and nothing is served at the workbench's path.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { until } from './lib/host-checks.mjs';
import { prepareNextFixture } from './lib/next-fixture.mjs';
import { bundleBytes, checkProductionPage, workbenchCodeIn, writeHeroFile } from './lib/production-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { project, next: nextBin } = prepareNextFixture(root);
writeHeroFile(project);
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1' };

const built = spawnSync(process.execPath, [nextBin, 'build'], { cwd: project, env, encoding: 'utf8' });
assert.equal(built.status, 0, `next build succeeds:\n${built.stdout}\n${built.stderr}`);
const statics = path.join(project, '.next/static');
assert.deepEqual(workbenchCodeIn(statics), [], 'Next.js: the browser bundles hold none of the workbench\'s code');
console.log(`Next.js production build: ${bundleBytes(statics)} bytes of JS and CSS in .next/static`);

const port = await new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});
const server = spawn(process.execPath, [nextBin, 'start', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: project, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let output = '';
server.stdout.on('data', (chunk) => { output += chunk; });
server.stderr.on('data', (chunk) => { output += chunk; });
const exited = new Promise((resolve) => server.on('exit', resolve));

let browser;
try {
  const url = `http://127.0.0.1:${port}/`;
  await until(async () => (await fetch(url)).ok, `next start serves the page:\n${output}`, 60_000);
  assert.equal((await fetch(`${url}__dialstudio`)).status, 404, 'Next.js: no workbench in production');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  await checkProductionPage(browser, url, 'Next.js');
  // Server-rendered HTML already has the current values: no flash of the defaults before hydration.
  const html = await (await fetch(url)).text();
  assert.match(html, /<output id="size">73<\/output>/, 'Next.js: the server-rendered page has the current value');
  console.log('✓ Next.js production build carries only current values');
} finally {
  await browser?.close();
  try { process.kill(-server.pid, 'SIGTERM'); } catch {}
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
  try { process.kill(-server.pid, 'SIGKILL'); } catch {}
}
