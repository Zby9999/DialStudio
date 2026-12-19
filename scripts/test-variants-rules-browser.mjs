// One module at one URL, two Works, two tabs. Only the built CLI and the
// workbench edit values. The Stage token identifies a full document load.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { dialkit } from '../dist/vite/index.js';
import { startDevProxy } from '../dist/host/index.js';
import { printColors, sizeSlider } from './lib/studio-workbench.mjs';
import { dialstudio, until } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const stage = p => p.frameLocator('iframe.dialstudio-stage');
const token = p => stage(p).locator('body').evaluate(el => el.ownerDocument.defaultView.loadToken);
const choice = (p, n) => p.getByRole('listbox').locator('[data-seed="' + n + '"]');
const caption = (p, n, size) => stage(p).getByText([n, size, 0, 32].join('/'), { exact: true }).waitFor();
const cover = (p, n, size) => until(async () => {
  const [, green] = await printColors(choice(p, n));
  return Math.abs(green - size) < 8;
}, 'Cover ' + n + ' at size ' + size);
const errors = [];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const react of [false, true]) await exercise(react);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

// Pause the real request while the proxy delivers a concurrent CLI edit.
async function duringSelection(page, seed, edit) {
  const gate = Promise.withResolvers();
  const writing = r => r.url().endsWith('/__dialstudio/write') && r.postDataJSON().event === 'dialstudio:subject-write';
  await page.route('**/__dialstudio/write', async route => {
    if (writing(route.request())) await gate.promise;
    await route.continue();
  });
  try {
    const sent = page.waitForRequest(writing);
    await choice(page, seed).click();
    await sent;
    await edit();
  } finally {
    gate.resolve();
    await page.unrouteAll({ behavior: 'wait' });
  }
}

async function exercise(react) {
  const project = fs.mkdtempSync(path.join(scratch, 'variants-rules-'));
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const read = (id = 'print') => JSON.parse(fs.readFileSync(path.join(project, 'dialstudio/works', id, 'ink.json')));
  const cli = (...args) => dialstudio(path.join(root, 'dist/writer/cli.js'), project, ...args, '--work=print');
  const variants = (...args) => cli('variants', 'ink', ...args);
  let server;
  async function start() {
    if (!react) {
      server = await startDevProxy({ root: project, serve: project });
      return server.workbench;
    }
    server = await createServer({ root: project, configFile: false, logLevel: 'error',
      server: { host: '127.0.0.1', port: 0 }, plugins: [dialkit()],
      resolve: { alias: [{ find: /^mallestudio$/, replacement: path.join(root, 'dist/index.js') }] },
    });
    await server.listen();
    return server.resolvedUrls.local[0] + '__dialstudio';
  }
  async function open(address, work = 'print') {
    const p = await context.newPage();
    p.setDefaultTimeout(8000);
    p.on('pageerror', e => errors.push(e.stack));
    await p.goto(address + '?work=' + work);
    await sizeSlider(p).waitFor();
    await until(() => read(work).values.pattern === 7, 'initial Subject');
    return p;
  }
  try {
    fs.cpSync(path.join(root, 'scripts/fixtures/seed'), project, { recursive: true });
    fs.mkdirSync(path.join(project, 'dialstudio/works'), { recursive: true });
    fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
      works: ['print', 'other'].map(id => ({ id, title: id, url: react ? '/react.html' : '/' })),
    }));
    for (const [source, target] of [['browser.global.js', 'vendor.js'], ['styles.css', 'styles.css']]) {
      fs.copyFileSync(path.join(root, 'dist/vanilla', source), path.join(project, target));
    }
    const module = path.join(project, react ? 'react.jsx' : 'print.js');
    fs.writeFileSync(module, 'window.loadToken = crypto.randomUUID();\n' + fs.readFileSync(module, 'utf8')
      .replace("type: 'seed', default: 7 }", `type: 'seed', default: 7, rules: { size: { oneOf: [30] } },
        derive: s => s === 9 ? { size: 99 } : {} }, title: { type: 'text', default: 'original' }`));
    const address = await start();
    const a = await open(address);
    await caption(a, 7, 30);
    const first = await token(a);
    assert.ok(first);
    variants('set', 'size=70');
    await caption(a, 7, 70);
    assert.equal(await token(a), first);
    await until(() => !read().seedState.pending, 'derive settled');
    assert.deepEqual(read().seedRules, { size: { oneOf: [70] } });
    if (!react) {
      await duringSelection(a, 8, async () => {
        variants('set', 'size=41');
        await caption(a, 8, 41);
      });
      await until(() => read().values.pattern === 8 && read().values.size === 41 &&
        read().seedState.generated.size === 41 && !read().seedState.pending, 'merged Seed and rule change');
      cli('set', 'ink.pattern', '7');
      await caption(a, 7, 41);
      variants('set', 'size=70');
      await caption(a, 7, 70);
      await until(() => !read().seedState.pending, 'callback settled again');
    }
    const b = await open(address);
    const other = await open(address, 'other');
    const tabs = [a, b];
    const tokens = await Promise.all([a, b, other].map(token));
    const check = async (n, size) => {
      await Promise.all(tabs.map(p => caption(p, n, size)));
      await until(() => read().values.size === size && !read().seedState.pending, 'settled size ' + size);
    };
    await check(7, 70);
    await caption(other, 7, 30);
    await cover(other, 8, 30);
    await a.mouse.move(20, 100);
    await choice(a, 8).hover();
    const hover = a.frameLocator('iframe[data-dialstudio-peek]');
    await hover.getByText('8/70/0/32').waitFor();
    variants('set', 'size=20');
    await check(7, 20);
    await hover.getByText('8/20/0/32').waitFor();
    await Promise.all(tabs.map(p => cover(p, 8, 20)));
    cli('set', 'ink.size', '85', 'ink.title', 'mine');
    await check(7, 85);
    // Change only defaults, with both controls tuned. The last picture wins.
    variants('set', 'size=35');
    variants('set', 'size=50', 'title=fresh');
    await hover.getByText('8/50/0/32').waitFor();
    await Promise.all(tabs.map(p => cover(p, 8, 50)));
    // The renderer is serial. Once a later visible Cover has painted,
    // no earlier in-flight draw may have replaced the new picture.
    await Promise.all(tabs.map(p => cover(p, 10, 50)));
    for (const p of tabs) assert.ok(Math.abs((await printColors(choice(p, 8)))[1] - 50) < 8);
    await hover.getByText('8/50/0/32').waitFor();
    await check(7, 85);
    assert.equal(read().values.title, 'mine');
    await cover(other, 8, 30);
    await caption(other, 7, 30);
    assert.equal(read('other').seedRules, undefined);
    assert.deepEqual(await Promise.all([a, b, other].map(token)), tokens);
    const slider = sizeSlider(a);
    const box = await slider.boundingBox();
    const dot = await slider.locator('.dialkit-slider-default').boundingBox();
    assert.ok(Math.abs(dot.x + dot.width / 2 - box.x - box.width / 2) < 1.5);
    await a.mouse.move(20, 100);
    await stage(a).locator('canvas').click();
    await a.keyboard.press('ControlOrMeta+z');
    await check(7, 50);
    assert.equal(read().values.title, 'fresh');
    await a.keyboard.press('ControlOrMeta+Shift+z');
    await check(7, 85);
    const reset = a.getByRole('button', { name: 'Reset Title to default' });
    await reset.click();
    await until(() => read().values.title === 'fresh', 'reset to new Seed default');
    await reset.waitFor({ state: 'detached' });

    const y = box.y + box.height / 2;
    const midpoint = Math.round(box.x + box.width / 2);
    await a.mouse.move(midpoint - 30, y);
    await a.mouse.down();
    const readings = [];
    for (let x = midpoint - 18; x <= midpoint + 18; x++) {
      await a.mouse.move(x, y);
      readings.push(Number(await slider.getAttribute('aria-valuenow')));
    }
    await a.mouse.up();
    const held = readings.filter(v => v === 50).length;
    assert.ok(readings[0] < 50 && readings.at(-1) > 50);
    assert.ok(held >= 11 && held <= 13 + 2 * Math.ceil(box.width / 100), '12 CSS px detent, observed ' + held);
    await check(7, readings.at(-1));
    await choice(a, 9).click();
    await check(9, 99);
    await a.keyboard.press('ControlOrMeta+z');
    await check(7, readings.at(-1));
    await a.keyboard.press('ControlOrMeta+Shift+z');
    await check(9, 99);
    assert.deepEqual(await Promise.all([a, b, other].map(token)), tokens);
    await a.reload();
    await caption(a, 9, 99);
    assert.notEqual(await token(a), first);
    await Promise.all([a, b, other].map(p => p.close()));
    await server.close();
    cli('set', 'ink.size', '44');
    variants('set', 'size=44');
    assert.deepEqual(read().seedState.pending.explicitKeys, ['size']);
    assert.equal(JSON.parse(variants('--sample', '9', '--json')).samples[0].derivePending, true);
    const restarted = await start();
    const p = await context.newPage();
    p.setDefaultTimeout(10000);
    await p.goto(restarted + '?work=print');
    await caption(p, 9, 44);
    await until(() => !read().seedState.pending && read().seedState.generated.size === 99, 'offline derive settlement');
    await cover(p, 10, 44);
    await choice(p, 10).click();
    await caption(p, 10, 44);
    await until(() => read().values.pattern === 10, 'selection persisted');
    variants('drop', 'size');
    await caption(p, 10, 62);
    variants('clear');
    await caption(p, 10, 30);
    assert.equal(read().seedRules, undefined);
    if (!react) {
      await until(() => !read().seedState.pending, 'clear settled');
      const port = server.port;
      await server.close();
      variants('set', 'size=65');
      cli('set', 'ink.pattern', '11');
      server = await startDevProxy({ root: project, serve: project, port });
      await caption(p, 11, 65);
      await stage(p).locator('canvas').click();
      await p.keyboard.press('ControlOrMeta+z');
      await caption(p, 10, 65);
      await until(() => read().values.pattern === 10, 'reconnect undo persisted');
      await server.close();
      variants('set', 'size=60');
      cli('set', 'ink.size', '53');
      server = await startDevProxy({ root: project, serve: project, port });
      await caption(p, 10, 53);
      await p.keyboard.press('ControlOrMeta+z');
      await caption(p, 10, 60);
      await until(() => read().values.size === 60, 'undo the offline tuning alone');
      await p.close();
      await server.close();
      fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
        works: [{ id: 'print', title: 'print', url: '/?ink-only' }],
      }));
      const solo = await context.newPage();
      await solo.goto(await start() + '?work=print');
      await stage(solo).getByText('10/60//', { exact: true }).waitFor();
      cli('set', 'paper.gap', '59');
      cli('variants', 'paper', 'set', 'gap=45');
      cli('label', 'ink.size', '尺寸');
      await solo.getByRole('slider', { name: '尺寸' }).waitFor();
      await stage(solo).locator('canvas').click();
      await solo.keyboard.press('ControlOrMeta+z');
      const paper = () => JSON.parse(fs.readFileSync(path.join(project, 'dialstudio/works/print/paper.json')));
      await until(() => paper().values.gap === 45, 'undo uses the new unmounted default');
      await duringSelection(solo, 11, async () => {
        cli('variants', 'paper', 'set', 'gap=40');
        cli('label', 'ink.size', '大小');
        await solo.getByRole('slider', { name: '大小' }).waitFor();
      });
      await until(() => read().values.pattern === 11, 'delayed selection persisted');
      assert.equal(paper().values.gap, 40);
      assert.equal(paper().seedState.generated.gap, 40);
      await stage(solo).getByRole('button', { name: 'Toggle paper' }).click();
      await stage(solo).getByText('11/60/0/40', { exact: true }).waitFor();
      await solo.close();
      await server.close();
      variants('set', 'title=sample');
      cli('set', 'ink.title', 'retire me');
      fs.writeFileSync(module, fs.readFileSync(module, 'utf8').replace("title: { type: 'text', default: 'original' },", ''));
      const retired = await context.newPage();
      await retired.goto(await start() + '?work=print');
      await until(() => read().retired?.title?.value === 'retire me', 'removed target retires tuning');
      assert.deepEqual(JSON.parse(variants('--json')).effectiveRules, { size: { oneOf: [60] } });
    }
    console.log(react ? 'React' : 'Vanilla', 'live rules, tabs, Covers, defaults, history and restart passed');
  } finally {
    await context.close();
    await server?.close();
    fs.rmSync(project, { recursive: true, force: true });
  }
}
