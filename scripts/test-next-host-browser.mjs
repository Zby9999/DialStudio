// Run after npm run build. Next.js (Ticket #19): scripts/fixtures/next-host, a minimal App Router app whose
// next.config wraps its config in withDialKit (mallestudio/next), run with `next dev` (Turbopack) and driven
// headlessly. withDialKit starts the dev proxy beside `next dev`; through it the workbench works, a drag is
// kept in dialstudio/, `mallestudio set` reaches the running page, and the Subject file is the same text as
// on Vite and bundler-free sites (scripts/lib/host-checks.mjs). Next's hot updates pass through the proxy.
//
// The app's own dependencies (next, react, motion; pinned in its package-lock.json) are installed once into
// .test-projects/next-host/node_modules, which needs the network the first time; the built package is
// copied in beside them as node_modules/mallestudio on every run.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { checkChangeBeforeConnect, checkHost, heroFileText, until } from './lib/host-checks.mjs';
import { checkWithdrawnSave, dragSize, sizeSlider } from './lib/studio-workbench.mjs';
import { prepareNextFixture } from './lib/next-fixture.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const { project, modules } = prepareNextFixture(root);

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});
const nextPort = await freePort();
const next = spawn(process.execPath, [path.join(modules, 'next/dist/bin/next'), 'dev', '--port', String(nextPort)], {
  cwd: project,
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', DIALKIT_SAVE: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let output = '';
next.stdout.on('data', (chunk) => { output += chunk; });
next.stderr.on('data', (chunk) => { output += chunk; });
const exited = new Promise((resolve) => next.on('exit', resolve));

let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  await until(() => /Workbench: (\S+)/.test(output) || next.exitCode !== null, 'next dev printed the workbench address', 60_000).catch(() => {
    assert.fail(`next dev did not start the workbench:\n${output}`);
  });
  if (next.exitCode !== null) assert.fail(`next dev exited:\n${output}`);
  const workbench = /Workbench: (\S+)/.exec(output)[1];
  const origin = new URL(workbench).origin;
  assert.match(origin, /^http:\/\/localhost:\d+$/, 'the workbench is on localhost');
  assert.notEqual(Number(new URL(origin).port), nextPort, 'the workbench has a port of its own beside next dev');

  const { bench, latency } = await checkHost({ browser, origin, project, cli, host: 'Next.js' });

  // A WebSocket through the proxy only from a page of the proxy's own origin: another site's is cut at once (the
  // page's own reaches Next, as the hot update below shows).
  const wsStatus = (origin) => new Promise((resolve) => {
    const req = http.request(`${new URL(workbench).origin}/_next/webpack-hmr`, { headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', origin } });
    req.on('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode); });
    req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', () => resolve('refused'));
    req.setTimeout(10_000, () => { req.destroy(); resolve('no answer'); });
    req.end();
  });
  assert.equal(await wsStatus('https://evil.example'), 'refused', 'another site cannot open a socket through the proxy');

  // A hot update through the proxy: edit the server component; the stage updates in place, no reload, values kept.
  const stage = bench.frameLocator('iframe[data-dialstudio-stage]');
  const frame = async () => (await bench.locator('iframe[data-dialstudio-stage]').elementHandle()).contentFrame();
  await until(async () => (await stage.locator('#label').innerText()) === 'first', 'the page shows its label');
  const load = await (await frame()).evaluate(() => window.__load);
  const page = path.join(project, 'app/page.js');
  fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace("const LABEL = 'first';", "const LABEL = 'second';"));
  await until(async () => (await stage.locator('#label').innerText()) === 'second', 'Next\'s hot update reaches the page in the stage', 30_000);
  assert.equal(await (await frame()).evaluate(() => window.__load), load, 'a hot update, not a reload');
  assert.equal(await stage.locator('#size').innerText(), '70', 'the value is kept across the hot update');

  // A change to the file before the page's EventSource connects (#54).
  await checkChangeBeforeConnect({ browser, url: `${origin}/`, file: path.join(project, 'dialstudio/works/default/hero.json'), host: 'Next.js', kind: 'events' });

  // With a manifest, the same Next.js route can be used as a named Work or
  // as a read-only Cover. Its legacy route keeps its independent default values.
  const file = path.join(project, 'dialstudio/works/print/hero.json');
  const legacy = path.join(project, 'dialstudio/works/default/hero.json');
  const original = fs.readFileSync(legacy, 'utf8');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, heroFileText({ size: 56, gap: 13 }));
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
    works: [{ id: 'print', title: 'Print', url: '/?scene=print#work' }],
  }));
  const named = await browser.newPage();
  await named.goto(origin + '/__dialstudio?work=print');
  const shown = () => named.frameLocator('iframe[data-dialstudio-stage]').locator('#size').innerText();
  await until(async () => await shown() === '56' && await sizeSlider(named).getAttribute('aria-valuenow') === '56',
    'the named Next.js workbench hydrates with its own size', 30000);
  const host = await browser.newPage();
  await host.goto(origin + '/__dialstudio/studio.json');
  await host.evaluate(() => {
    for (const name of ['named', 'preview']) {
      const frame = document.createElement('iframe');
      frame.name = name;
      frame.dataset.dialstudioStage = '';
      frame.dataset.dialstudioWork = 'print';
      if (name === 'preview') frame.dataset.dialstudioPreview = '';
      frame.src = '/?scene=print#work';
      document.body.append(frame);
    }
  });
  const sizeIn = name => host.frameLocator('iframe[name=' + name + ']').locator('#size').innerText();
  await until(async () => await sizeIn('named') === '56' && await sizeIn('preview') === '56',
    'both Next.js frames use the named snapshot after hydration', 30000);
  fs.writeFileSync(file, heroFileText({ size: 59, gap: 13 }));
  await until(async () => await sizeIn('named') === '59', 'only the live Work follows a file change');
  assert.equal(await sizeIn('preview'), '56');
  assert.equal(await host.frame({ name: 'preview' }).evaluate(() => !!window[Symbol.for('dialkit.sourceWriter')]), false);
  assert.equal(fs.readFileSync(legacy, 'utf8'), original, 'Next.js kept the implicit Work independent');
  const nextSize = await dragSize(named, 0.81);
  await until(async () => await shown() === String(nextSize) &&
    JSON.parse(fs.readFileSync(file, 'utf8')).values.size === nextSize &&
    await sizeIn('named') === String(nextSize), 'a real Next.js sidebar drag updates only the live Work');
  assert.equal(await sizeIn('preview'), '56');
  assert.equal(fs.readFileSync(legacy, 'utf8'), original);
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({ works: [] }));
  const declaration = path.join(project, 'app/hero.js');
  await checkWithdrawnSave(named, declaration);
  await named.close();
  await host.close();
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
    works: [{ id: 'print', title: 'Print', url: '/?scene=print#work' }],
  }));
  const authorized = await browser.newPage();
  await authorized.goto(origin + '/__dialstudio?work=print');
  await authorized.locator('button[data-action="save"]').click({ timeout: 15000 });
  await until(() => fs.readFileSync(declaration, 'utf8').includes('size: [' + nextSize + ','),
    'a listed Next.js Work can use the HTTP source writer');
  await authorized.close();

  console.log(`Next.js: withDialKit gives the workbench and Subject files beside next dev; a drag is kept, set reaches the page in ${latency} ms without a reload, values survive a reload, the file matches the other hosts, hot updates pass through`);
} finally {
  await browser?.close();
  // next dev starts worker processes of its own: stop the whole group.
  try {
    process.kill(-next.pid, 'SIGTERM');
  } catch {}
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
  try {
    process.kill(-next.pid, 'SIGKILL');
  } catch {}
}
