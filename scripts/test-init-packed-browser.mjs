// Run after npm run build, or pass the release .tgz to test that exact archive (#27).
// `mallestudio init` (issue #26) with the package as npm would hand it out: `npm pack` of this
// checkout, installed by init itself into three fresh projects (Vite with React, Next.js, a site without a bundler).
// One command each sets the project up and checks the workbench; then a Subject is declared as an agent would, the dev
// server is started the way init's last line says, and a headless browser opens the workbench: the page is in the
// stage, its control in the sidebar, and its value file in dialstudio/.
//
// Nothing is downloaded: every install runs with npm's offline mode. Vite, React and motion are this checkout's own,
// linked in (`file:`); Next.js and its React come from npm's cache (the versions scripts/fixtures/next-host pins, so a
// machine that ran the Next.js tests has them). DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const modules = path.join(root, 'node_modules');
const [candidate, ...extra] = process.argv.slice(2);
if (extra.length || (candidate !== undefined && (!candidate.endsWith('.tgz') || !fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()))) {
  throw new Error('expected one existing .tgz file or no argument to pack the current checkout');
}
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const work = fs.mkdtempSync(path.join(scratch, 'init-packed-'));
// Includes setup failures before Chrome ever starts.
process.once('exit', () => fs.rmSync(work, { recursive: true, force: true }));
const offline = { ...process.env, npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false', NEXT_TELEMETRY_DISABLED: '1', BROWSER: 'none' };

function packageUnderTest() {
  if (candidate) {
    // Use the same bytes even when the archive lives in a directory with spaces.
    const local = path.join(work, 'candidate.tgz');
    fs.copyFileSync(candidate, local);
    return local;
  }
  const pack = spawnSync('npm', ['pack', '--ignore-scripts', '--pack-destination', work, '--json'], { cwd: root, encoding: 'utf8' });
  assert.equal(pack.status, 0, pack.stderr);
  return path.join(work, JSON.parse(pack.stdout)[0].filename);
}
const tarball = packageUnderTest();

// The command itself from the tarball too (as `npx --package <tgz> mallestudio` would run it), installed into a folder
// of its own; the plain site's vendored build and its `serve` come from there.
const tool = path.join(work, 'tool');
fs.mkdirSync(tool);
fs.writeFileSync(path.join(tool, 'package.json'), '{"private":true}');
const toolInstall = spawnSync('npm', ['install', '--ignore-scripts', '--loglevel=error', tarball], { cwd: tool, encoding: 'utf8', env: offline });
assert.equal(toolInstall.status, 0, toolInstall.stderr);
const installed = path.join(tool, 'node_modules/mallestudio');
const manifest = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8'));
assert.equal(manifest.name, 'mallestudio');
assert.equal(manifest.license, 'MIT');
assert.equal(manifest.publishConfig.access, 'public');
assert.deepEqual(Object.keys(manifest.bin), ['mallestudio']);
assert.equal(manifest.version, JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version);
function files(dir) {
  return fs.readdirSync(dir, { recursive: true }).filter(file => fs.statSync(path.join(dir, file)).isFile());
}
const expected = [
  'LICENSE', 'README.md', 'package.json',
  ...files(path.join(root, 'dist')).map(name => path.join('dist', name)),
  ...['SKILL.md', 'commands.md', 'install.md'].map(name => path.join('skills/mallestudio', name)),
];
assert.deepEqual(files(installed).sort(), expected.sort(), 'only the expected build, package metadata and Skill files');
for (const file of expected) {
  assert.ok(fs.readFileSync(path.join(installed, file)).equals(fs.readFileSync(path.join(root, file))), `stale packed file: ${file}`);
}
for (const file of expected.filter(name => /\.[cm]?js$/.test(name))) {
  const code = fs.readFileSync(path.join(installed, file), 'utf8');
  assert.doesNotMatch(code, /\b(?:from\s*|import\s*\(?\s*|require\s*\(\s*)['"]dialstudio(?:\/|['"])/, file);
}
const cli = path.join(installed, manifest.bin.mallestudio);
const bin = path.join(tool, 'node_modules/.bin/mallestudio');
if (process.platform === 'win32') assert.ok(fs.existsSync(bin + '.cmd'), 'npm links the mallestudio command');
else assert.equal(fs.realpathSync(bin), fs.realpathSync(cli), 'npm links the packed CLI');
console.log(`✓ mallestudio@${manifest.version}: ${expected.length} installed files match this build`);

const nextPins = JSON.parse(fs.readFileSync(path.join(root, 'scripts/fixtures/next-host/package.json'), 'utf8')).dependencies;

function write(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}

function npmInstall(dir) {
  const result = spawnSync('npm', ['install', '--loglevel=error'], { cwd: dir, encoding: 'utf8', env: offline });
  assert.equal(result.status, 0, `npm install --offline in ${path.basename(dir)}: ${result.stderr}`);
}

function init(dir, ...args) {
  const result = spawnSync(process.execPath, [cli, 'init', '--package', tarball, ...args], { cwd: dir, encoding: 'utf8', env: offline, timeout: 240_000 });
  assert.equal(result.status, 0, `init in ${path.basename(dir)}:\n${result.stdout}\n${result.stderr}`);
  assert.equal(result.stderr, '');
  return result.stdout;
}

function checkSkill(dir, output) {
  assert.match(output, /done: .*Workbench URL ending in \/__dialstudio/);
  const note = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  // The pinned Next.js dev server appends its own instructions on first startup.
  const [block, ...rest] = note.split('<!-- mallestudio:end -->\n');
  assert.equal(rest.length, 1, 'exactly one project Skill block');
  assert.match(block, /^<!-- mallestudio:begin -->\n.*\.agents\/skills\/mallestudio\/SKILL\.md.*\n.*\/__dialstudio.*\n$/);
  if (path.basename(dir) === 'next') {
    assert.match(rest[0], /^\n<!-- BEGIN:nextjs-agent-rules -->[\s\S]+<!-- END:nextjs-agent-rules -->\n\n<!-- BEGIN:nextjs-agent-upgrade -->[\s\S]+<!-- END:nextjs-agent-upgrade -->\n$/);
  } else assert.equal(rest[0], '');
  for (const skill of ['.agents/skills/mallestudio', '.claude/skills/mallestudio']) {
    for (const name of ['SKILL.md', 'install.md', 'commands.md']) {
      const file = path.join(dir, skill, name);
      assert.equal(fs.realpathSync(file), path.join(fs.realpathSync(dir), skill, name));
      assert.deepEqual(fs.readFileSync(file), fs.readFileSync(path.join(installed, 'skills/mallestudio', name)));
    }
  }
  // Compare every project file outside the package manager and framework caches.
  function snapshot(at = dir) {
    return Object.fromEntries(fs.readdirSync(at, { withFileTypes: true })
      .filter(entry => !['node_modules', '.next'].includes(entry.name))
      .map(entry => {
        const file = path.join(at, entry.name);
        return [entry.name, entry.isDirectory() ? snapshot(file) : [fs.statSync(file).mtimeMs, fs.readFileSync(file)]];
      }));
  }
  const before = snapshot();
  assert.match(init(dir), /already set up: nothing changed/);
  assert.deepEqual(snapshot(), before);
}

{
  const dir = path.join(work, 'opt-out');
  write(dir, { 'index.html': '<head></head>' });
  init(work, 'opt-out', '--no-skill', '--no-start');
  for (const name of ['.agents', '.claude', 'AGENTS.md']) assert.ok(!fs.existsSync(path.join(dir, name)));
  assert.ok(fs.existsSync(path.join(dir, 'dialstudio/works/default')));
  const out = init(work, 'opt-out', '--no-start');
  assert.doesNotMatch(out, /already set up/);
  assert.ok(fs.existsSync(path.join(dir, '.agents/skills/mallestudio/SKILL.md')));
  assert.ok(!fs.existsSync(path.join(work, '.agents')));
}

/** Start a dev server from `command` (a shell line), until it prints its Workbench address. */
async function start(dir, command) {
  const child = spawn(command, { cwd: dir, shell: true, detached: true, env: offline, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const begun = Date.now();
  let match;
  while (!(match = /Workbench:\s+(http\S+)/.exec(output.replace(/\x1b\[[0-9;]*m/g, '')))) {
    if (child.exitCode !== null || Date.now() - begun > 120_000) assert.fail(`${command} did not start:\n${output}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const stop = () => new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', resolve);
    try { process.kill(-child.pid, 'SIGTERM'); } catch { resolve(); }
    setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 5000);
  });
  return { url: match[1], stop };
}

/** The workbench shows the page in the stage and its Subject's control (no label yet: its key, capitalized) in the sidebar; the value file is written. */
async function checkWorkbench(browser, dir, url, pageText) {
  const page = await browser.newPage();
  try {
    await page.goto(url);
    const stage = page.frameLocator('iframe[data-dialstudio-stage]');
    await stage.getByText(pageText).waitFor({ timeout: 120_000 });
    await page.locator('[data-dialstudio-sidebar]').getByText('Radius', { exact: true }).waitFor({ timeout: 30_000 });
    const file = path.join(dir, 'dialstudio/works/default/card.json');
    const begun = Date.now();
    while (!fs.existsSync(file)) {
      if (Date.now() - begun > 10_000) assert.fail(`no ${file}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).values.radius, 24);
  } catch (error) {
    console.error('sidebar:', await page.locator('[data-dialstudio-sidebar]').innerText().catch(() => '?'));
    throw error;
  } finally {
    await page.close();
  }
}

const results = [];
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });

  // Vite with React: no mallestudio, no motion, no plugin yet.
  {
    const dir = path.join(work, 'vite');
    write(dir, {
      'package.json': JSON.stringify({ name: 'init-vite', private: true, type: 'module', scripts: { dev: 'vite --port 0' },
        dependencies: { react: `file:${modules}/react`, 'react-dom': `file:${modules}/react-dom`, motion: `file:${modules}/motion` }, devDependencies: { vite: `file:${modules}/vite` } }, null, 2),
      'vite.config.js': `import { defineConfig } from 'vite';\n\nexport default defineConfig({\n  plugins: [],\n});\n`,
      'index.html': '<!doctype html>\n<html>\n<head><title>Vite</title></head>\n<body><div id="root"></div><script type="module" src="/main.js"></script></body>\n</html>\n',
      'main.js': `import { createElement } from 'react';\nimport { createRoot } from 'react-dom/client';\ncreateRoot(document.getElementById('root')).render(createElement('p', null, 'Hello from Vite'));\n`,
    });
    npmInstall(dir);
    const out = init(dir);
    assert.match(out, /^project: Vite \(React\), npm\n✓ install   npm install \S+\.tgz\n✓ wire      added dialkit\(\) to the plugins in vite\.config\.js\n✓ folder    .*\n✓ skill     project Skill .* installed\n✓ workbench http:\/\/\S+ opens\ndone: start it with `npm run dev`/);
    assert.match(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'), /"mallestudio": "file:.*\.tgz"/);
    checkSkill(dir, out);
    // An agent's next step: a Subject on the page.
    write(dir, { 'main.js': `import { createElement } from 'react';\nimport { createRoot } from 'react-dom/client';\nimport { DialRoot, useDialKit } from 'mallestudio';\nimport 'mallestudio/styles.css';\nfunction App() {\n  const v = useDialKit('Card', { radius: [24, 0, 64] }, { id: 'card' });\n  return createElement('div', null, createElement('p', null, 'Hello from Vite ' + v.radius), createElement(DialRoot));\n}\ncreateRoot(document.getElementById('root')).render(createElement(App));\n` });
    const list = spawnSync(process.execPath, [cli, 'list'], { cwd: dir, encoding: 'utf8' });
    assert.equal(list.status, 0, `mallestudio list after init: ${list.stderr}`);
    const server = await start(dir, 'npm run dev');
    try {
      await checkWorkbench(browser, dir, server.url, 'Hello from Vite 24');
    } finally {
      await server.stop();
    }
    results.push('Vite');
  }

  // Next.js: next, react, react-dom and motion installed; no next.config yet.
  {
    const dir = path.join(work, 'next');
    write(dir, {
      'package.json': JSON.stringify({ name: 'init-next', private: true, scripts: { dev: 'next dev' }, dependencies: nextPins }, null, 2),
      'app/layout.js': `export default function Layout({ children }) {\n  return <html><body>{children}</body></html>;\n}\n`,
      'app/page.js': `export default function Page() {\n  return <p>Hello from Next</p>;\n}\n`,
    });
    npmInstall(dir);
    const out = init(dir);
    assert.match(out, /^project: Next\.js \(React\), npm\n✓ install   npm install \S+\.tgz\n✓ wire      created next\.config\.mjs with withDialKit\n✓ folder    .*\n✓ skill     project Skill .* installed\n✓ workbench http:\/\/\S+ opens\ndone: start it with `npm run dev`/);
    checkSkill(dir, out);
    write(dir, {
      'app/card.js': `'use client';\nimport { DialRoot, useDialKit } from 'mallestudio';\nimport 'mallestudio/styles.css';\nexport function Card() {\n  const v = useDialKit('Card', { radius: [24, 0, 64] }, { id: 'card' });\n  return <><p>Hello from Next {v.radius}</p><DialRoot /></>;\n}\n`,
      'app/page.js': `import { Card } from './card';\nexport default function Page() {\n  return <Card />;\n}\n`,
    });
    const server = await start(dir, 'npm run dev');
    try {
      await checkWorkbench(browser, dir, server.url, 'Hello from Next 24');
    } finally {
      await server.stop();
    }
    results.push('Next.js');
  }

  // A site without a bundler: HTML and a script, no package.json.
  {
    const dir = path.join(work, 'plain');
    write(dir, {
      'index.html': '<!doctype html>\n<html>\n<head>\n  <title>Plain</title>\n</head>\n<body>\n  <p id="out">Hello from HTML</p>\n  <script src="app.js"></script>\n</body>\n</html>\n',
      'app.js': '',
    });
    const out = init(dir);
    assert.match(out, /^project: a site without a bundler\n✓ install   copied the browser build into vendor\/mallestudio\/\n✓ wire      index\.html loads .*\n✓ folder    .*\n✓ skill     project Skill .* installed\n✓ workbench http:\/\/\S+ opens\ndone: start it with `npx --package \S+\.tgz mallestudio serve`/);
    assert.ok(!fs.existsSync(path.join(dir, 'package.json')), 'no package.json is made');
    assert.equal(fs.readFileSync(path.join(dir, 'vendor/mallestudio/browser.global.js'), 'utf8'), fs.readFileSync(path.join(tool, 'node_modules/mallestudio/dist/vanilla/browser.global.js'), 'utf8'), 'the packed browser build');
    checkSkill(dir, out);
    write(dir, { 'app.js': `const kit = DialKit.createDialKit('Card', { radius: [24, 0, 64] }, { id: 'card' });\nDialKit.createDialRoot();\nkit.subscribe((v) => { document.getElementById('out').textContent = 'Hello from HTML ' + v.radius; });\n` });
    // What init's last line says, `npx --package <tgz> mallestudio serve`: the packed CLI.
    const server = await start(dir, `"${process.execPath}" "${cli}" serve`);
    try {
      await checkWorkbench(browser, dir, server.url, 'Hello from HTML 24');
    } finally {
      await server.stop();
    }
    results.push('no bundler');
  }

  console.log(`✓ init with the packed package: ${results.join(', ')} set up by one command each, idempotent, workbench open with the page and its Subject`);
} finally {
  await browser?.close();
}

// A release candidate also runs the integration suites against the installed files.
// Keep the test harness outside node_modules so Vite processes the fixtures normally.
if (candidate) {
  const verify = path.join(work, 'verify');
  fs.cpSync(installed, verify, { recursive: true });
  for (const dir of ['scripts', 'eval/skill']) {
    fs.cpSync(path.join(root, dir), path.join(verify, dir), { recursive: true });
  }
  for (const name of fs.readdirSync(path.join(verify, 'scripts')).sort()) {
    if (!/^test-(?:cli-migrate.*|cli-skill|skill-eval-check|(?:seed-)?production.*)\.mjs$/.test(name)) continue;
    console.log(`Checking packed package with ${name}`);
    const result = spawnSync(process.execPath, [path.join('scripts', name)], { cwd: verify, stdio: 'inherit', env: offline });
    assert.equal(result.status, 0, name);
  }
}
