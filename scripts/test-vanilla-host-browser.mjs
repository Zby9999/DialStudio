// Run after npm run build. A site with no bundler (Ticket #19): scripts/fixtures/vanilla-host, plain HTML and
// scripts with the vendored vanilla browser build and no package.json, served by `dialstudio serve` (the dev
// proxy in src/proxy) and driven headlessly. The workbench works, a drag is kept in dialstudio/, `dialstudio
// set` reaches the running page, and the Subject file is the same text as on Vite and Next.js
// (scripts/lib/host-checks.mjs). Also: what the server refuses.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { checkChangeBeforeConnect, checkHost, checkRetired, until } from './lib/host-checks.mjs';
import { startWriter } from '../dist/host/index.js';
import { clickSaveWhileBusy } from './lib/cli-workbench.mjs';
import { dragSize, listWorks, sizeSlider } from './lib/studio-workbench.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'vanilla-host-'));
fs.cpSync(path.join(root, 'scripts/fixtures/vanilla-host'), project, { recursive: true });
const vendor = path.join(project, 'vendor/dialstudio');
fs.mkdirSync(vendor, { recursive: true });
fs.copyFileSync(path.join(root, 'dist/vanilla/browser.global.js'), path.join(vendor, 'browser.global.js'));
fs.copyFileSync(path.join(root, 'dist/vanilla/styles.css'), path.join(vendor, 'styles.css'));
// Nothing to build with: no package.json, no node_modules, no bundler config.
assert.deepEqual(fs.readdirSync(project).sort(), ['app.js', 'index.html', 'vendor']);
// Things the server must not hand out: a dot-file, and a folder whose index.html links outside the site.
fs.writeFileSync(path.join(project, '.env'), 'SECRET=1\n');
const outside = fs.mkdtempSync(path.join(scratch, 'outside-'));
fs.writeFileSync(path.join(outside, 'secret.html'), '<p>secret</p>');
fs.mkdirSync(path.join(project, 'escape'));
fs.symlinkSync(path.join(outside, 'secret.html'), path.join(project, 'escape/index.html'));

const server = spawn(process.execPath, [cli, 'serve'], { cwd: project, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
server.stdout.on('data', (chunk) => { output += chunk; });
server.stderr.on('data', (chunk) => { output += chunk; });
const exited = new Promise((resolve) => server.on('exit', resolve));

/** A raw request, with the headers a browser would not let a page set. */
function request(url, { method = 'GET', headers = {}, body, full = false } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      res.resume();
      res.on('end', () => resolve(full ? res : res.statusCode));
    });
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      resolve(full ? res : res.statusCode);
    });
    req.on('error', reject);
    req.end(body);
  });
}

let browser, writer;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const start = Date.now();
  while (!/Workbench: (\S+)/.test(output)) {
    if (server.exitCode !== null || Date.now() - start > 10_000) assert.fail(`dialstudio serve did not start:\n${output}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const workbench = /Workbench: (\S+)/.exec(output)[1];
  const origin = new URL(workbench).origin;
  assert.match(origin, /^http:\/\/localhost:\d+$/, 'the workbench is on localhost');

  const { bench, latency } = await checkHost({ browser, origin, project, cli, host: 'bundler-free' });

  // What the server refuses: a foreign Host (DNS rebinding), a write from another origin or without JSON,
  // dot-files, and anything outside the folder.
  const port = new URL(origin).port;
  const write = JSON.stringify({ event: 'dialstudio:subject-write', data: { work: 'default', from: 'x', subject: 'hero', text: '{"values":{"size":1}}', base: null } });
  assert.equal(await request(`http://127.0.0.1:${port}/`, { headers: { host: 'evil.example' } }), 421, 'a foreign Host is refused');
  assert.equal(await request(`http://127.0.0.1:${port}/__dialstudio/write`, { method: 'POST', headers: { host: `localhost:${port}`, origin: 'https://evil.example', 'content-type': 'application/json' }, body: write }), 403, 'a write from another origin is refused');
  assert.equal(await request(`http://127.0.0.1:${port}/__dialstudio/write`, { method: 'POST', headers: { host: `localhost:${port}`, origin, 'content-type': 'text/plain' }, body: write }), 403, 'a write that is not JSON (a simple cross-site request) is refused');
  assert.equal(await request(`${origin}/.env`), 404, 'dot-files are not served');
  assert.equal(await request(`${origin}/%2e%2e/package.json`), 404, 'nothing outside the folder is served');
  const redirect = await request(`${origin}/vendor`, { full: true });
  assert.deepEqual([redirect.statusCode, redirect.headers.location], [301, 'vendor/'], 'a folder without its slash is redirected, relative to itself');
  assert.equal(await request(`${origin}/escape/`), 404, 'an index.html that links outside the folder is not served');
  assert.equal(JSON.parse(fs.readFileSync(path.join(project, 'dialstudio/works/default/hero.json'), 'utf8')).values.size, 70, 'the refused writes changed nothing');

  // A change to the file before the page's EventSource connects (#54).
  await checkChangeBeforeConnect({ browser, url: `${origin}/`, file: path.join(project, 'dialstudio/works/default/hero.json'), host: 'bundler-free', kind: 'events' });

  // A control removed from the code and put back (issue #74).
  await checkRetired({
    browser, url: `${origin}/`, project, cli, host: 'bundler-free',
    code: path.join(project, 'app.js'),
    withoutSize: (code) => code.replace('size: [40, 0, 100, 1], ', ''),
    narrowed: (code) => code.replace('size: [40, 0, 100, 1]', 'size: [40, 0, 60, 1]'),
    other: { key: 'gap', value: 12 },
  });

  writer = await startWriter({ root: project, origin, token: false });
  await checkAliasChange(bench, origin, writer.port);
  console.log(`Bundler-free site: dialstudio serve gives the workbench and Subject files; a drag is kept, set reaches the page in ${latency} ms without a reload, values survive a reload, the file matches the other hosts, foreign requests are refused`);
} finally {
  await browser?.close();
  await writer?.close();
  server.kill('SIGTERM');
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
  if (server.exitCode === null) server.kill('SIGKILL');
  fs.rmSync(project, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
}

// Load the same vanilla page with a shared config. Chrome uses an import map,
// and the standalone source writer resolves the same import via jsconfig.
async function checkAliasChange(page, origin, port) {
  const read = name => fs.readFileSync(path.join(project, name), 'utf8');
  const write = (name, text) => fs.writeFileSync(path.join(project, name), text);
  const controls = '{ size: [40, 0, 100, 1], gap: [8, 0, 32, 1] }';
  const config = `export const settings = ${controls};\n`;
  write('config.js', config);
  write('other.js', config);
  write('app.js', "import { settings } from '@config';\n" + read('app.js').replace(controls, 'settings'));
  write('index.html', read('index.html').replace('<head>', `<head><script>globalThis.DIALKIT_WRITER = ${port};</script>`).replace('<script src="app.js">',
    '<script type="importmap">{"imports":{"@config":"./config.js"}}</script><script type="module" src="app.js">'));
  const pointTo = file => write('.paths.json', JSON.stringify({ compilerOptions: { paths: { '@config': [file] } } }));
  write('jsconfig.json', JSON.stringify({ extends: './.paths.json' }));
  pointTo('./config.js');
  listWorks(project, 'default', 'night');
  await page.frameLocator('iframe[data-dialstudio-stage]').locator('script[type=importmap]').waitFor({ state: 'attached' });
  await page.goto(origin + '/__dialstudio?work=night');
  const shown = page.frameLocator('iframe[data-dialstudio-stage]').locator('#size');
  const subject = () => JSON.parse(read('dialstudio/works/night/hero.json'));
  await until(async () => subject().values.size === 40 && await shown.innerText() === '40', 'night loaded the imported config');
  const size = await dragSize(page, 0.75);
  await until(async () => subject().values.size === size && Number(await shown.innerText()) === size, 'night kept its drag');
  const save = page.locator('button[data-action="save"]');
  const guard = fs.mkdtempSync(path.join(project, '.dialstudio-publish-' + process.pid + '-'));
  try {
    await clickSaveWhileBusy(project, save, () => read('config.js'), guard);
    pointTo('./other.js');
  } finally {
    fs.rmdirSync(guard);
  }
  await until(async () => await save.getAttribute('data-state') === 'failed' || read('config.js') !== config,
    'Save reported the result after the alias changed');
  assert.equal(read('config.js'), config);
  assert.equal(read('other.js'), config);
  assert.match(await save.getAttribute('title') ?? await save.getAttribute('data-dial-title'), /@config.*resolves differently/);
  assert.equal(subject().defaults.size, 40);
  assert.equal(subject().values.size, size);
  assert.equal(await sizeSlider(page).getAttribute('aria-valuenow'), String(size));
  pointTo('./config.js');
  await save.click();
  await until(() => read('config.js') === config.replace('[40,', '[' + size + ','), 'retry saved the original config');
  assert.equal(read('other.js'), config);
  await page.close();
  console.log('A named workbench refuses a redirected import, keeps its drag and saves once the alias is restored.');
}
