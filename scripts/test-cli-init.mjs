// Run after npm run build. `mallestudio init` (issue #26) on fresh projects made here: it tells Vite, Next.js and a
// site without a bundler apart, installs the package, adds the plugin or the script reference, creates dialstudio/,
// starts the dev server and checks the workbench opens. Running it again changes nothing; a failure names its step.
//
// The package manager is a stand-in `npm` on PATH that records its arguments and links this checkout as the installed
// package, so nothing is downloaded. Vite is this checkout's own, linked into the project. The packed package with
// real installs, Next.js included, is checked by scripts/test-init-packed-browser.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-init-')));

// The stand-in npm: `npm install <spec>...` adds each spec to package.json and links node_modules/<name>; the
// mallestudio spec links this checkout. Every call is appended to npm.log in the project.
const bin = path.join(scratch, 'bin');
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, 'npm'), `#!/usr/bin/env node
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
fs.appendFileSync('npm.log', args.join(' ') + '\\n');
if (process.env.FAKE_NPM_FAIL) { console.error('npm error code E404'); process.exit(1); }
if (args[0] !== 'install') process.exit(0);
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
pkg.dependencies ??= {};
for (const spec of args.slice(1).filter((a) => !a.startsWith('-'))) {
  const name = spec === 'motion' ? 'motion' : 'mallestudio';
  pkg.dependencies[name] = spec;
  const target = path.join('node_modules', name);
  fs.mkdirSync('node_modules', { recursive: true });
  fs.rmSync(target, { recursive: true, force: true });
  fs.symlinkSync(name === 'mallestudio' ? ${JSON.stringify(root)} : path.join(${JSON.stringify(root)}, 'node_modules', name), target);
}
fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\\n');
`, { mode: 0o755 });

const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
let count = 0;

/** A new project folder holding `files` (path → text). */
function project(files) {
  const dir = path.join(scratch, `p${++count}`);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}
/** Link one of this checkout's packages into the project, as an install would have put it there. */
function link(dir, name) {
  fs.mkdirSync(path.join(dir, 'node_modules/.bin'), { recursive: true });
  fs.symlinkSync(path.join(root, 'node_modules', name), path.join(dir, 'node_modules', name));
  if (name === 'vite') fs.symlinkSync(path.join(root, 'node_modules/vite/bin/vite.js'), path.join(dir, 'node_modules/.bin/vite'));
}
function run(dir, args, extra = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, 'init', ...args], { cwd: dir, env: { ...env, ...extra } });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('exit', (code) => resolve({ code, out, err }));
  });
}
async function ok(dir, args = []) {
  const result = await run(dir, args);
  assert.equal(result.code, 0, `init exits 0 (stdout: ${result.out}\nstderr: ${result.err})`);
  assert.equal(result.err, '', 'nothing on stderr');
  return result.out;
}
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
/** Every file of the project outside node_modules, by path. */
function snapshot(dir) {
  const out = {};
  const visit = (at) => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const full = path.join(at, entry.name);
      if (entry.isDirectory()) visit(full);
      else out[path.relative(dir, full)] = fs.readFileSync(full, 'utf8');
    }
  };
  visit(dir);
  return out;
}

let passed = 0;
async function test(name, body) {
  await body();
  passed++;
  console.log(`  ✓ ${name}`);
}

const PLAIN_HTML = '<!doctype html>\n<html>\n<head>\n  <title>Site</title>\n</head>\n<body>\n  <script src="app.js"></script>\n</body>\n</html>\n';

try {
  await test('a site without a bundler: the browser build is copied in, index.html loads it, dialstudio/ is made', async () => {
    const dir = project({ 'index.html': PLAIN_HTML, 'app.js': '' });
    const out = await ok(dir, ['--no-start']);
    assert.equal(read(dir, 'vendor/mallestudio/browser.global.js'), read(root, 'dist/vanilla/browser.global.js'));
    assert.equal(read(dir, 'vendor/mallestudio/styles.css'), read(root, 'dist/vanilla/styles.css'));
    assert.equal(read(dir, 'index.html'), '<!doctype html>\n<html>\n<head>\n  <title>Site</title>\n  <link rel="stylesheet" href="vendor/mallestudio/styles.css">\n  <script src="vendor/mallestudio/browser.global.js"></script>\n</head>\n<body>\n  <script src="app.js"></script>\n</body>\n</html>\n');
    assert.ok(fs.statSync(path.join(dir, 'dialstudio/works/default')).isDirectory());
    assert.ok(!fs.existsSync(path.join(dir, 'npm.log')), 'no package manager for a site without package.json');
    assert.match(out, /^project: a site without a bundler\n/);
  });

  await test('a site without a bundler: init starts mallestudio serve and checks the workbench; a second run changes nothing', async () => {
    const dir = project({ 'index.html': PLAIN_HTML, 'app.js': '' });
    const first = await ok(dir);
    assert.match(first, /\n✓ skill     project Skill .* installed\n✓ workbench http:\/\/\S+\/__dialstudio opens\n/);
    assert.match(first, /\ndone: start it with `npx mallestudio serve`/);
    const before = snapshot(dir);
    const second = await ok(dir);
    assert.deepEqual(snapshot(dir), before, 'nothing changed');
    assert.match(second, /\n- install   vendor\/mallestudio\/ is up to date\n- wire      index.html already loads Dialstudio\n- folder    dialstudio\/ is there\n- skill     project Skill .* up to date\nalready set up: nothing changed\n✓ workbench /);
  });

  await test('Vite with React: installs mallestudio and motion, adds dialkit() to the plugins, the workbench opens', async () => {
    const config = `import { defineConfig } from 'vite';\n\nexport default defineConfig({\n  server: { host: '127.0.0.1' },\n  plugins: [],\n});\n`;
    const dir = project({
      'package.json': JSON.stringify({ name: 'v', private: true, type: 'module', scripts: { dev: 'vite' }, dependencies: { react: '^18.2.0' }, devDependencies: { vite: '^8.0.0' } }),
      'vite.config.ts': config,
      'index.html': '<!doctype html><html><head></head><body><div id="root"></div></body></html>\n',
    });
    link(dir, 'vite');
    const out = await ok(dir, ['--package', root]);
    assert.equal(read(dir, 'npm.log'), `install ${root} motion\n`);
    assert.equal(read(dir, 'vite.config.ts'), `import { defineConfig } from 'vite';\nimport { dialkit } from 'mallestudio/vite';\n\nexport default defineConfig({\n  server: { host: '127.0.0.1' },\n  plugins: [dialkit()],\n});\n`);
    assert.match(out, /^project: Vite \(React\), npm\n✓ install   npm install \S+ motion\n✓ wire      added dialkit\(\) to the plugins in vite.config.ts\n✓ folder    created dialstudio\/works\/default\/ for the Subject files\n✓ skill     project Skill .* installed\n✓ workbench http:\/\/\S+\/__dialstudio opens\ndone: start it with `npm run dev`/);
    const before = snapshot(dir);
    const again = await ok(dir, ['--package', root, '--no-start']);
    assert.deepEqual(snapshot(dir), { ...before, 'npm.log': before['npm.log'] }, 'no second install, no second plugin');
    assert.match(again, /- install   already in package.json: mallestudio, motion\n- wire      vite.config.ts already uses dialkit\(\)\n/);
  });

  await test('Vite without a config: one is created', async () => {
    const dir = project({ 'package.json': JSON.stringify({ name: 'v', private: true, devDependencies: { vite: '^8.0.0', mallestudio: '0.1.0' } }), 'index.html': '' });
    const out = await ok(dir, ['--no-start']);
    assert.equal(read(dir, 'vite.config.mjs'), `import { defineConfig } from 'vite';\nimport { dialkit } from 'mallestudio/vite';\n\nexport default defineConfig({\n  plugins: [dialkit()],\n});\n`);
    assert.match(out, /✓ wire      created vite.config.mjs with dialkit\(\)\n/);
  });

  await test('Vite configs in other shapes: a variable, a function, no plugins key, CommonJS', async () => {
    const cases = [
      ['vite.config.js', `import react from '@vitejs/plugin-react';\nconst config = { plugins: [react()] };\nexport default config;\n`,
        `import react from '@vitejs/plugin-react';\nimport { dialkit } from 'mallestudio/vite';\nconst config = { plugins: [react(), dialkit()] };\nexport default config;\n`],
      ['vite.config.mts', `import { defineConfig } from 'vite';\nexport default defineConfig(({ mode }) => {\n  return {\n    base: '/',\n  };\n});\n`,
        `import { defineConfig } from 'vite';\nimport { dialkit } from 'mallestudio/vite';\nexport default defineConfig(({ mode }) => {\n  return {\n    plugins: [dialkit()],\n    base: '/',\n  };\n});\n`],
      ['vite.config.cjs', `const { defineConfig } = require('vite');\nmodule.exports = defineConfig({});\n`,
        `const { defineConfig } = require('vite');\nconst { dialkit } = require('mallestudio/vite');\nmodule.exports = defineConfig({ plugins: [dialkit()] });\n`],
    ];
    for (const [name, text, expected] of cases) {
      const dir = project({ 'package.json': JSON.stringify({ devDependencies: { vite: '8', mallestudio: '0.1.0' } }), [name]: text });
      await ok(dir, ['--no-start']);
      assert.equal(read(dir, name), expected, name);
    }
  });

  await test('Next.js: the exported config is wrapped in withDialKit, once', async () => {
    const cases = [
      ['next.config.ts', `import type { NextConfig } from 'next';\n\nconst nextConfig: NextConfig = {};\n\nexport default nextConfig;\n`,
        `import type { NextConfig } from 'next';\nimport { withDialKit } from 'mallestudio/next';\n\nconst nextConfig: NextConfig = {};\n\nexport default withDialKit(nextConfig);\n`],
      ['next.config.js', `/** @type {import('next').NextConfig} */\nmodule.exports = { reactStrictMode: true };\n`,
        `const { withDialKit } = require('mallestudio/next');\n\n/** @type {import('next').NextConfig} */\nmodule.exports = withDialKit({ reactStrictMode: true });\n`],
    ];
    for (const [name, text, expected] of cases) {
      const dir = project({ 'package.json': JSON.stringify({ scripts: { dev: 'next dev' }, dependencies: { next: '16', react: '19' } }), [name]: text });
      const out = await ok(dir, ['--no-start', '--package', root]);
      assert.equal(read(dir, name), expected, name);
      assert.match(out, /^project: Next.js \(React\), npm\n/);
      assert.match(out, new RegExp(`✓ wire      wrapped the config in ${name.replace('.', '\\.')} in withDialKit\\(…\\)\\n`));
      await ok(dir, ['--no-start']);
      assert.equal(read(dir, name), expected, `${name} again`);
    }
    const bare = project({ 'package.json': JSON.stringify({ dependencies: { next: '16', mallestudio: '0', motion: '12', react: '19' } }) });
    await ok(bare, ['--no-start']);
    assert.match(read(bare, 'next.config.mjs'), /^import \{ withDialKit \} from 'mallestudio\/next';\n[\s\S]*export default withDialKit\(nextConfig\);\n$/);
  });

  await test('the package manager follows the lock file', async () => {
    const dir = project({ 'package.json': JSON.stringify({ devDependencies: { vite: '8' } }), 'pnpm-lock.yaml': '' });
    const pnpm = path.join(bin, 'pnpm');
    fs.writeFileSync(pnpm, `#!/bin/sh\necho "$@" >> pnpm.log\n`, { mode: 0o755 });
    try {
      const out = await ok(dir, ['--no-start']);
      assert.equal(read(dir, 'pnpm.log'), 'add mallestudio\n');
      assert.match(out, /^project: Vite, pnpm\n✓ install   pnpm add mallestudio\n/);
    } finally {
      fs.rmSync(pnpm);
    }
  });

  await test('a failure names the step it stopped at, and the steps before it stay done', async () => {
    const install = project({ 'package.json': JSON.stringify({ devDependencies: { vite: '8' } }) });
    let result = await run(install, ['--no-start'], { FAKE_NPM_FAIL: '1' });
    assert.equal(result.code, 1);
    assert.match(result.err, /^error: init stopped at install: `npm install mallestudio` failed:\n  npm error code E404\n$/);
    assert.ok(!fs.existsSync(path.join(install, 'vite.config.mjs')), 'nothing after the failed step');

    const wire = project({ 'package.json': JSON.stringify({ devDependencies: { vite: '8', mallestudio: '0' } }), 'vite.config.js': `export default makeConfig();\n` });
    result = await run(wire, ['--no-start']);
    assert.equal(result.code, 1);
    assert.equal(result.err, `error: init stopped at wire: could not find the config object in vite.config.js; add \`dialkit()\` from 'mallestudio/vite' to the plugins in vite.config.js by hand, then run init again\n`);

    const start = project({ 'package.json': JSON.stringify({ devDependencies: { vite: '8', mallestudio: '0' } }) });
    result = await run(start, []);
    assert.equal(result.code, 1);
    assert.match(result.out, /✓ folder    created dialstudio\/works\/default\//);
    assert.equal(result.err, `error: init stopped at workbench: vite is not installed in node_modules; install the project's dependencies, then run init again\n`);

    const nothing = project({ 'README.md': '' });
    result = await run(nothing, []);
    assert.equal(result.err, `error: init stopped at detect: ${nothing} is not a Vite or Next.js project and has no index.html\n`);

    const dialkit = project({ 'package.json': JSON.stringify({ dependencies: { vite: '8', dialkit: '2.3.0' } }) });
    result = await run(dialkit, []);
    assert.equal(result.err, 'error: init stopped at detect: this project uses DialKit: move it with `mallestudio migrate` instead\n');
  });

  await test('a dev server that exits early is reported with its last output', async () => {
    const dir = project({ 'package.json': JSON.stringify({ devDependencies: { vite: '8', mallestudio: '0' } }), 'vite.config.js': 'export default {};\n' });
    fs.mkdirSync(path.join(dir, 'node_modules/.bin'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'node_modules/.bin/vite'), '#!/bin/sh\necho "Error: port taken"\nexit 3\n', { mode: 0o755 });
    const result = await run(dir, []);
    assert.equal(result.code, 1);
    assert.equal(result.err, 'error: init stopped at workbench: the dev server exited (3) before printing a Workbench address:\n  Error: port taken\n');
  });

  await test('init leaves legacy configs intact and explains how to update their package imports', async () => {
    for (const [kind, config] of [
      ['vite', "import { dialkit } from 'dialstudio/vite'; export default { plugins: [dialkit()] };"],
      ['next', "const { withDialKit } = require('dialstudio/next'); module.exports = withDialKit({});"],
    ]) {
      const file = kind + '.config.js';
      const dir = project({ 'package.json': JSON.stringify({ dependencies: { [kind]: '*' } }), [file]: config });
      const result = await run(dir, ['--no-start']);
      assert.equal(result.code, 1);
      assert.match(result.err, /replace the old package imports with mallestudio/);
      assert.equal(read(dir, file), config);
      assert.ok(!fs.existsSync(path.join(dir, 'npm.log')));
    }
  });

  await test('init updates both tags generated by the previous plain HTML installer exactly once', async () => {
    const html = '<head><link rel="stylesheet" href="vendor/dialstudio/styles.css"><script src="vendor/dialstudio/browser.global.js"></script></head>';
    const dir = project({ 'index.html': html });
    await ok(dir, ['--no-start']);
    assert.equal(read(dir, 'index.html'), html.replaceAll('vendor/dialstudio', 'vendor/mallestudio'));
    assert.match(await ok(dir, ['--no-start']), /already set up: nothing changed/);
  });

  await test('script tags go before a script already in the head; a site loading the browser build another way is left alone', async () => {
    const dir = project({ 'index.html': '<html>\n<head>\n  <script src="early.js"></script>\n</head>\n<body></body>\n</html>\n' });
    await ok(dir, ['--no-start']);
    assert.equal(read(dir, 'index.html'), '<html>\n<head>\n  <link rel="stylesheet" href="vendor/mallestudio/styles.css">\n  <script src="vendor/mallestudio/browser.global.js"></script>\n  <script src="early.js"></script>\n</head>\n<body></body>\n</html>\n');
    const cdn = '<html><head><script src="https://cdn.example/mallestudio/dist/vanilla/browser.global.js"></script></head></html>\n';
    const other = project({ 'index.html': cdn });
    const out = await ok(other, ['--no-start', '--package', '/x/mallestudio.tgz']);
    assert.equal(read(other, 'index.html'), cdn);
    assert.match(out, /- wire      index.html already loads Dialstudio\n/);
    assert.match(out, /done: start it with `npx --package \/x\/mallestudio.tgz mallestudio serve`/, 'serve from the same package init used');
  });

  await test('a CommonJS config keeps its use strict first; a project on another bundler is refused', async () => {
    const dir = project({ 'package.json': JSON.stringify({ devDependencies: { vite: '8', mallestudio: '0' } }), 'vite.config.cjs': `'use strict';\n// import nothing here\nmodule.exports = { plugins: [] };\n` });
    await ok(dir, ['--no-start']);
    assert.equal(read(dir, 'vite.config.cjs'), `'use strict';\nconst { dialkit } = require('mallestudio/vite');\n// import nothing here\nmodule.exports = { plugins: [dialkit()] };\n`);
    const webpack = project({ 'package.json': JSON.stringify({ devDependencies: { webpack: '5' } }), 'index.html': '<html><head></head></html>' });
    const result = await run(webpack, []);
    assert.equal(result.err, 'error: init stopped at detect: this project builds with webpack; init sets up Vite, Next.js and sites without a bundler: add the plugin by hand (README, Quick start)\n');
    assert.equal(read(webpack, 'index.html'), '<html><head></head></html>', 'nothing written');
  });

  await test('the Skill sends 装上 Dialstudio to install.md, whose steps are the ones init reports', async () => {
    const skill = read(root, 'skills/mallestudio/SKILL.md');
    assert.match(skill, /装上 Dialstudio[^\n]*\[install\.md\]\(install\.md\)/);
    const install = read(root, 'skills/mallestudio/install.md');
    const steps = [...install.matchAll(/^ {3}\| `(\w+)` \|/gm)].map((m) => m[1]);
    assert.deepEqual(steps, ['detect', 'install', 'wire', 'skill', 'workbench']);
    const source = read(root, 'src/cli/init.ts');
    for (const step of steps) assert.ok(source.includes(`step = '${step}'`) || source.includes(`'${step}'`), step);
  });

  console.log(`✓ init: ${passed} passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
