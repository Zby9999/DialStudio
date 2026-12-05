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
import { checkChangeBeforeConnect, checkHost, checkRetired } from './lib/host-checks.mjs';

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

let browser;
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

  const { latency } = await checkHost({ browser, origin, project, cli, host: 'bundler-free' });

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

  console.log(`Bundler-free site: dialstudio serve gives the workbench and Subject files; a drag is kept, set reaches the page in ${latency} ms without a reload, values survive a reload, the file matches the other hosts, foreign requests are refused`);
} finally {
  await browser?.close();
  server.kill('SIGTERM');
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
  if (server.exitCode === null) server.kill('SIGKILL');
  fs.rmSync(project, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
}
