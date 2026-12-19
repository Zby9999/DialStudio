// Run after npm run build. A site with no bundler (Ticket #19): scripts/fixtures/vanilla-host, plain HTML and
// scripts with the vendored vanilla browser build and no package.json, served by `mallestudio serve` (the dev
// proxy in src/proxy) and driven headlessly. The workbench works, a drag is kept in dialstudio/, `mallestudio
// set` reaches the running page, and the Subject file is the same text as on Vite and Next.js
// (scripts/lib/host-checks.mjs). Also: what the server refuses.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { checkChangeBeforeConnect, checkHost, checkRetired } from './lib/host-checks.mjs';
import { startWriter } from '../dist/host/index.js';
import { checkRedirectedImport, heroControls, heroConfig } from './lib/cli-workbench.mjs';
import { listWorks } from './lib/studio-workbench.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'vanilla-host-'));
fs.cpSync(path.join(root, 'scripts/fixtures/vanilla-host'), project, { recursive: true });
const vendor = path.join(project, 'vendor/mallestudio');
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
    if (server.exitCode !== null || Date.now() - start > 10_000) assert.fail(`mallestudio serve did not start:\n${output}`);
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
  console.log(`Bundler-free site: mallestudio serve gives the workbench and Subject files; a drag is kept, set reaches the page in ${latency} ms without a reload, values survive a reload, the file matches the other hosts, foreign requests are refused`);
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
  write('config.js', heroConfig);
  write('other.js', heroConfig);
  write('app.js', "import { settings } from '@config';\n" + read('app.js').replace(heroControls, 'settings'));
  write('index.html', read('index.html').replace('<head>', `<head><script>globalThis.DIALKIT_WRITER = ${port};</script>`).replace('<script src="app.js">',
    '<script type="importmap">{"imports":{"@config":"./config.js"}}</script><script type="module" src="app.js">'));
  const pointTo = file => write('.paths.json', JSON.stringify({ compilerOptions: { paths: { '@config': [file] } } }));
  write('jsconfig.json', JSON.stringify({ extends: './.paths.json' }));
  pointTo('./config.js');
  listWorks(project, 'default', 'night');
  await page.frameLocator('iframe[data-dialstudio-stage]').locator('script[type=importmap]').waitFor({ state: 'attached' });
  await page.goto(origin + '/__dialstudio?work=night');
  await checkRedirectedImport(page, project, 'night', {
    redirect: () => pointTo('./other.js'),
    restore: () => pointTo('./config.js'),
    other: 'other.js',
    reason: /@config.*resolves differently/,
  });
  assert.equal(read('other.js'), heroConfig);
}
