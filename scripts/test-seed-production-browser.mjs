// Real production exports in SSR, hydration, vanilla Vite and a vendored static site.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'vite';
import { dialkit } from '../dist/vite/index.js';
import { startDevProxy } from '../dist/host/index.js';
import { dialstudio, until } from './lib/host-checks.mjs';
import { installPackage, serveStatic, workbenchCodeIn } from './lib/production-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'seed-production-'));
const work = path.join(project, 'dialstudio/works/default');
const write = (file, data) => fs.writeFileSync(path.join(project, file), data);
const file = id => path.join(work, id + '.json');
const read = id => JSON.parse(fs.readFileSync(file(id)));
const snapshot = () => fs.readdirSync(work).sort().map(name => {
  const f = path.join(work, name);
  return [name, fs.statSync(f).mtimeMs, fs.readFileSync(f, 'utf8')];
});
const config = `{
  pattern: { type: 'seed', default: 7,
    rules: { size: { min: 20, max: 44, step: 2 }, gap: { oneOf: [12] } },
    derive: s => ({ gap: s + 30, weight: s + 40 }),
  },
  size: [62, 0, 100, 1], gap: [16, 0, 100, 1], weight: [20, 0, 100, 1],
}`;
const values = `({ pattern, size, gap, weight }) => [pattern, size, gap, weight].join('/')`;
const plain = `
  const { createDialKit, createDialRoot } = DialKit;
  const ink = createDialKit('Ink', ${config}, { id: 'ink' });
  const format = ${values};
  ink.subscribe(v => {
    document.querySelector('output').textContent = format(v);
    console.info('Print ' + format(v));
  });
  createDialRoot({ defaultOpen: true });`;
const browser = await chromium.launch({ channel: 'chrome' });
async function check(dir, route, expected) {
  const { server, url } = await serveStatic(dir);
  const page = await browser.newPage();
  const errors = [], prints = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.text().startsWith('Print ')) prints.push(m.text().slice(6));
    if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text());
  });
  page.on('request', r => {
    if (r.method() !== 'GET' || r.url().includes('__dialstudio')) errors.push(r.method() + ' ' + r.url());
  });
  try {
    await page.goto(url + route, { waitUntil: 'networkidle' });
    assert.deepEqual(errors, []);
    assert.deepEqual([...new Set(prints)], [expected], 'every render, starting with the first');
    assert.equal(await page.locator('output').innerText(), expected);
    assert.equal(await page.locator('.dialkit-root, [data-dialstudio-sidebar]').count(), 0);
  } finally {
    await page.close();
    server.close();
  }
}
try {
  installPackage(project);
  write('package.json', '{"type":"module"}');
  fs.copyFileSync(path.join(root, 'dist/vanilla/browser.global.js'), path.join(project, 'vendor.js'));
  write('index.html', '<!doctype html><body><output></output><script src="/vendor.js"></script><script>' +
    plain.replace('s + 40', 's + 10') + '</script>');
  // Let the real page author a file against an older callback. Tune Size and
  // change the Seed, then close the page before issuing a pending CLI edit.
  const proxy = await startDevProxy({ root: project, serve: project });
  const cli = (...args) => dialstudio(path.join(root, 'dist/writer/cli.js'), project, ...args);
  try {
    const page = await browser.newPage();
    await page.goto(proxy.workbench);
    await until(() => read('ink').values.weight === 17, 'initial generated values');
    cli('set', 'ink.pattern', '8', 'ink.size', '81');
    await until(() => read('ink').values.weight === 18 && !read('ink').seedState.pending, 'resolved CLI choice');
    await page.close();
  } finally { await proxy.close(); }
  const tuned = read('ink');
  cli('set', 'ink.pattern', '9', 'ink.gap', '12');
  const pending = read('ink');
  assert.deepEqual(pending.seedState.pending.explicitKeys, ['gap']);
  cli('variants', 'ink', 'set', 'size=73');
  const override = read('ink');
  cli('variants', 'ink', 'set', '--replace', '--rules', '{}');
  const empty = read('ink');
  write('index.html', '<!doctype html><body><output></output><script src="/vendor.js"></script><script>' + plain + '</script>');
  write('vanilla.html', '<!doctype html><body><output></output><script type="module" src="/vanilla.js"></script>');
  write('vanilla.js', "import * as DialKit from 'mallestudio/vanilla';" + plain);
  write('print.jsx', `import React from 'react';
    import { useDialKit, DialRoot } from 'mallestudio';
    const config = ${config};
    const format = ${values};
    export function Print() {
      const ink = useDialKit('Ink', config, { id: 'ink' });
      if (typeof window !== 'undefined') console.info('Print ' + format(ink));
      return <><output>{format(ink)}</output><DialRoot defaultOpen /></>;
    }`);
  write('server.jsx', `import React from 'react';
    import { renderToString } from 'react-dom/server';
    import { Print } from './print.jsx';
    export const html = renderToString(<Print />);`);
  write('client.jsx', `import React from 'react';
    import { hydrateRoot } from 'react-dom/client';
    import { Print } from './print.jsx';
    hydrateRoot(document.querySelector('main'), <Print />);`);
  const legacy = { defaults: tuned.defaults, values: { ...tuned.defaults, pattern: 8, gap: 80 } };
  for (const [name, input, expected] of [
    ['override', override, '9/73/12/49'], ['empty', empty, '9/62/12/49'],
    ['tuning', tuned, '8/81/38/48'], ['pending', pending, '9/44/12/49'],
    ['legacy', legacy, '8/32/80/48'], ['absent', null, '7/38/37/47'],
  ]) {
    if (input) fs.writeFileSync(file('ink'), JSON.stringify(input));
    else fs.unlinkSync(file('ink'));
    const before = snapshot();
    const bundle = options => build({ root: project, configFile: false, logLevel: 'error', plugins: [dialkit()],
      ssr: { noExternal: ['mallestudio'] }, build: options });
    await bundle({ ssr: 'server.jsx', outDir: 'ssr-' + name });
    const serverDir = path.join(project, 'ssr-' + name);
    assert.deepEqual(workbenchCodeIn(serverDir), []);
    // Each deployment runs its own Node process, with its own page singletons.
    const html = execFileSync(process.execPath, ['--conditions=production', '--input-type=module', '-e',
      "import { html } from './server.js'; process.stdout.write(html)"], {
      cwd: serverDir, encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production' },
    });
    assert.equal(html, '<output>' + expected + '</output>', 'SSR ' + name);
    write('react.html', '<!doctype html><body><main>' + html + '</main><script type="module" src="/client.jsx"></script>');
    const out = path.join(project, 'dist');
    await bundle({ outDir: out, rollupOptions: { input: ['react.html', 'vanilla.html'].map(f => path.join(project, f)) } });
    assert.deepEqual(workbenchCodeIn(out), []);
    await check(out, 'react.html', expected);
    await check(out, 'vanilla.html', expected);
    await check(project, 'index.html', expected);
    assert.deepEqual(snapshot(), before, 'production did not write to the Work');
    console.log(name, expected, 'SSR, hydration, vanilla build and static site passed');
  }
} finally {
  await browser.close();
  fs.rmSync(project, { recursive: true, force: true });
}
