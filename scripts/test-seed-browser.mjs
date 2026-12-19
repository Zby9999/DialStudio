// A real two-Subject print in two tabs on the plain-site development host.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { dialkit } from '../dist/vite/index.js';
import { startDevProxy } from '../dist/host/index.js';
import { dialstudio, until } from './lib/host-checks.mjs';
import { listWorks } from './lib/studio-workbench.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'seed-'));
const dir = work => path.join(project, 'dialstudio/works', work);
const read = (key, work = 'print') => JSON.parse(fs.readFileSync(path.join(dir(work), key + '.json')));
const cli = (...args) => dialstudio(path.join(root, 'dist/writer/cli.js'), project, ...args, '--work=print');
const stage = page => page.frameLocator('iframe.dialstudio-stage');
const click = (page, name) => stage(page).getByRole('button', { name, exact: true }).click();
const cover = (page, name) => page.getByRole('region', { name: 'Multiview' }).getByRole('button', { name, exact: true }).click();
const slider = (page, name) => page.getByRole('slider', { name, exact: true });
const traces = new Map();
const errors = [];
let browser, proxy, context, vite;
async function open(address = proxy.workbench, work = 'print') {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  traces.set(page, []);
  page.on('console', msg => {
    if (msg.text().startsWith('Print ')) traces.get(page).push(msg.text().slice(6));
  });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(address + '?work=' + work);
  await slider(page, 'Size').waitFor();
  return page;
}

async function pixels(page, [pattern, size, palette, gap]) {
  const image = await stage(page).locator('canvas').screenshot();
  const colors = await page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const at = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
    return [at(465, 15), at(240, 160)];
  }, new Uint8Array(image));
  assert.deepEqual(colors, [[pattern, gap, 80 + palette], [240, size, 85]]);
}

async function check(pages, expected, work = 'print') {
  const [pattern, size, palette, gap] = expected;
  await until(() => {
    assert.deepEqual(read('ink', work).values, { pattern, size });
    assert.deepEqual(read('paper', work).values, { palette, gap });
    return true;
  }, work + ' disk expected ' + expected.join('/') + ', last renders ' + pages.map(page => traces.get(page).at(-1)));
  await Promise.all(pages.map(async page => {
    await stage(page).getByText(expected.join('/'), { exact: true }).waitFor();
    await pixels(page, expected);
  }));
  console.log(work, pages.length, 'tabs and disk', expected.join('/'));
}

async function drag(page, name, positions, onHold) {
  const track = slider(page, name);
  const box = await track.boundingBox();
  const start = Number(await track.getAttribute('aria-valuenow'));
  const move = (x, steps) => page.mouse.move(box.x + box.width * x / 100, box.y + box.height / 2, { steps });
  await move(start, 1);
  await page.mouse.down();
  let value = start;
  for (const position of positions) {
    await move(position, onHold ? 6 : 2);
    const next = Number(await track.getAttribute('aria-valuenow'));
    assert.notEqual(next, value);
    value = next;
    await onHold?.(value);
  }
  await page.mouse.up();
  return value;
}

try {
  fs.cpSync(path.join(root, 'scripts/fixtures/seed'), project, { recursive: true });
  fs.mkdirSync(dir('print'), { recursive: true });
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
    works: ['print', 'other', 'layers', 'large', 'legacy'].map(id => ({ id, title: id, url: id === 'layers' ? '/?ink-only' : '/' })),
  }));
  fs.mkdirSync(dir('legacy'));
  fs.writeFileSync(path.join(dir('legacy'), 'title.json'), JSON.stringify({ values: { size: 60 } }));
  fs.mkdirSync(dir('large'));
  for (const [id, seed, key] of [['ink', 'pattern', 'size'], ['paper', 'palette', 'gap']]) {
    const values = id === 'ink' ? { pattern: 7, size: 62 } : { palette: 0, gap: 32 };
    fs.writeFileSync(path.join(dir('large'), id + '.json'), JSON.stringify({
      values, defaults: values,
      declared: { label: id, controls: { [seed]: { type: 'seed' }, [key]: { type: 'slider' } } },
    }));
  }
  for (const key of ['line', 'title']) {
    fs.writeFileSync(path.join(dir('large'), key + '.json'), JSON.stringify({
      values: { copy: 'A'.repeat(270000) }, defaults: { copy: 'B'.repeat(270000) },
      declared: { label: 'Text', controls: { copy: { type: 'text' } } },
    }));
  }
  for (const [source, target] of [['browser.global.js', 'vendor.js'], ['styles.css', 'styles.css']]) {
    fs.copyFileSync(path.join(root, 'dist/vanilla', source), path.join(project, target));
  }
  proxy = await startDevProxy({ root: project, serve: project });
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  // Until a legacy sibling has a default the Work cannot safely switch.
  {
    const a = await open(proxy.workbench, 'legacy');
    await check([a], [7, 62, 0, 32], 'legacy');
    const b = await open(proxy.workbench, 'legacy');
    await click(a, 'Next');
    await a.waitForTimeout(400);
    await check([a, b], [7, 62, 0, 32], 'legacy');
    await a.getByRole('region', { name: 'Variants' }).getByRole('option').nth(1).click();
    await check([a, b], [7, 62, 0, 32], 'legacy');
    assert.equal(await a.getByRole('spinbutton').inputValue(), '7', 'a refused choice keeps the original Seed');
    assert.deepEqual(read('title', 'legacy').values, { size: 60 });
    await Promise.all([a.close(), b.close()]);
  }

  // The total size of valid Subject files can exceed the single-file POST limit.
  {
    const a = await open(proxy.workbench, 'large');
    await check([a], [7, 62, 0, 32], 'large');
    const b = await open(proxy.workbench, 'large');
    const response = a.waitForResponse(res => res.url().endsWith('/__dialstudio/write') &&
      res.request().postDataJSON().event === 'dialstudio:subject-write');
    await click(a, 'Next');
    const result = await response;
    console.log('Grouped request bytes and status', result.request().postDataBuffer().length, result.status());
    assert.ok(result.request().postDataBuffer().length > 2_004_096);
    assert.equal(result.status(), 204);
    await check([a, b], [8, 62, 0, 32], 'large');
    for (const key of ['line', 'title']) assert.ok(read(key, 'large').values.copy === 'B'.repeat(270000));
    await b.keyboard.press('ControlOrMeta+z');
    await check([a, b], [7, 62, 0, 32], 'large');
    for (const key of ['line', 'title']) assert.ok(read(key, 'large').values.copy === 'A'.repeat(270000));
    await Promise.all([a.close(), b.close()]);
  }

  // Paper is still part of the Work before it mounts in this visit.
  {
    const peer = await open(proxy.workbench, 'layers');
    await click(peer, 'Toggle paper');
    await check([peer], [7, 62, 0, 32], 'layers');
    await click(peer, 'Next palette');
    await check([peer], [7, 62, 1, 32], 'layers');
    await peer.locator('[data-dialstudio-subjects] [data-subject="paper"]').click();
    const tuned = await drag(peer, 'Gap', [59]);
    await check([peer], [7, 62, 1, tuned], 'layers');
    const page = await open(proxy.workbench, 'layers');
    await page.getByRole('button', { name: 'Back to Multiview' }).click();
    await cover(page, 'layers');
    await stage(page).getByText('7/62//', { exact: true }).waitFor();
    await click(page, 'Next');
    await stage(page).getByText('8/62//', { exact: true }).waitFor();
    await check([peer], [8, 62, 1, 32], 'layers');
    await page.keyboard.press('ControlOrMeta+z');
    await check([peer], [7, 62, 1, tuned], 'layers');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await check([peer], [8, 62, 1, 32], 'layers');
    await click(page, 'Toggle paper');
    await check([page, peer], [8, 62, 1, 32], 'layers');
    await click(page, 'Previous');
    await check([page, peer], [7, 62, 1, tuned], 'layers');
    await peer.locator('[data-dialstudio-subjects] [data-subject="ink"]').click();
    await slider(peer, 'Size').waitFor();
    await Promise.all([peer.close(), page.close()]);
  }

  const a = await open();
  const base = [7, 62, 0, 32];
  await check([a], base);
  const metadata = page => stage(page).locator('canvas').evaluate(canvas =>
    canvas.ownerDocument.defaultView.DialKit.DialStore.getSeeds());
  assert.deepEqual(await metadata(a), [
    { id: 'ink', path: 'pattern', value: 7, label: 'Seed' },
    { id: 'paper', path: 'palette', value: 0, label: 'Seed' },
  ]);
  cli('batch', JSON.stringify([['label', 'ink.pattern', '图案'], ['hint', 'ink.pattern', '选择图案']]));
  await until(async () => {
    assert.deepEqual((await metadata(a))[0], { id: 'ink', path: 'pattern', value: 7, label: '图案', hint: '选择图案' });
    return true;
  }, 'Seed label and hint follow the CLI');
  const b = await open();
  const tabs = [a, b];
  const mod = /Mac/.test(await a.evaluate(() => navigator.platform)) ? 'Meta' : 'Control';
  const undo = page => page.keyboard.press(mod + '+z');
  const redo = page => page.keyboard.press(mod + '+Shift+z');
  const tuned = await drag(a, 'Size', [84]);
  await check(tabs, [7, tuned, 0, 32]);
  await a.getByRole('button', { name: 'Back to Multiview' }).click();
  await cover(a, 'other');
  await check([a], base, 'other');
  await click(b, 'Previous');
  await check([b], [6, 62, 0, 32]);
  await a.keyboard.press('Escape');
  await cover(a, 'print');
  await check(tabs, [6, 62, 0, 32]);
  await a.keyboard.press('r');
  await check(tabs, [7, tuned, 0, 32]);
  console.log('Back, another Work sharing the URL, peer selection, Escape, re-entry, R restored the draft.');
  for (const driver of tabs) {
    // Reload both hosts to start a new session with only the chosen values.
    await Promise.all(tabs.map(page => page.reload()));
    const original = [7, tuned, 0, 32];
    await check(tabs, original);
    await stage(a).locator('canvas').click();
    await a.keyboard.press('r');
    const next = [8, 62, 0, 32];
    await check(tabs, next);
    const last = await drag(a, 'Size', [73, 79, 87], value => check(tabs, [8, value, 0, 32]));
    await undo(driver);
    await check(tabs, next);
    await undo(driver);
    await check(tabs, original);
    await redo(driver);
    await check(tabs, next);
    await redo(driver);
    await check(tabs, [8, last, 0, 32]);
    await click(a, 'Previous');
    await check(tabs, original);
    console.log('Held drag and Seed undo/redo from', driver === a ? 'source' : 'peer');
  }
  const first = await drag(a, 'Size', [45]);
  const second = await drag(a, 'Size', [28]);
  await check(tabs, [7, second, 0, 32]);
  await undo(b);
  await check(tabs, [7, first, 0, 32]);
  await undo(b);
  await check(tabs, [7, tuned, 0, 32]);

  async function oneSelection(action, expected) {
    const start = tabs.map(page => traces.get(page).length);
    await action();
    await check(tabs, expected);
    for (const [i, page] of tabs.entries()) {
      const deliveries = traces.get(page).slice(start[i]);
      assert.deepEqual(deliveries, [expected.join('/')], 'one invocation per selection, including duplicate calls');
      console.log('Tab', i + 1, 'renderer calls', deliveries.length, deliveries[0]);
    }
  }
  await oneSelection(() => cli('set', 'paper.gap', '41', 'ink.pattern', '6', 'ink.size', '56'), [6, 56, 0, 41]);
  await oneSelection(() => cli('set', 'ink.pattern', '5', 'paper.gap', '29'), [5, 62, 0, 29]);
  await oneSelection(() => undo(b), [6, 56, 0, 41]);
  await oneSelection(() => undo(b), [7, tuned, 0, 32]);
  await oneSelection(() => redo(b), [6, 56, 0, 41]);
  await oneSelection(() => click(a, 'Next palette'), [6, 62, 1, 32]);
  await oneSelection(() => undo(b), [6, 56, 0, 41]);
  await click(a, 'Toggle paper');
  await stage(a).getByText('6/56//', { exact: true }).waitFor();
  await click(a, 'Next');
  await check([b], [7, tuned, 0, 32]);
  await undo(a);
  await check([b], [6, 56, 0, 41]);
  await click(a, 'Toggle paper');
  await check(tabs, [6, 56, 0, 41]);
  console.log('Two commands, two gestures, atomic selection and detached Paper passed.');
  await click(a, 'Versions');
  await stage(a).getByRole('menuitem', { name: 'New', exact: true }).click();
  await click(a, 'Reset ink');
  await check(tabs, base);
  await click(a, 'Versions');
  await stage(a).getByRole('menuitemradio', { name: 'V2', exact: true }).click();
  await check(tabs, [6, 56, 0, 41]);
  await undo(a);
  await check(tabs, base);
  await redo(a);
  await check(tabs, [6, 56, 0, 41]);
  await undo(a);
  await check(tabs, base);
  await click(a, 'Versions');
  await stage(a).getByRole('menuitemradio', { name: 'V1', exact: true }).click();
  await check(tabs, base);
  await click(a, 'Versions');
  await stage(a).getByRole('menuitemradio', { name: 'V2', exact: true }).click();
  await check(tabs, [6, 56, 0, 41]);
  console.log('Reset and preset selection, undo, V1 and V2 passed.');

  // A fresh host has no inactive drafts. Resetting the chosen Seed to its
  // defaults has also replaced the old 7/83 draft, even for a live peer.
  await click(a, 'Next');
  await check(tabs, base);
  await Promise.all(tabs.map(page => page.reload()));
  await check(tabs, base);
  await click(a, 'Previous');
  await check(tabs, [6, 62, 0, 32]);
  await click(a, 'Next');
  await check(tabs, base);

  // B switches before the 200 ms timer can send A's drag. Observe the
  // actual POSTs to ensure the test really exercised the unsent path.
  const writes = [];
  const isWrite = req => req.url().endsWith('/__dialstudio/write') &&
    req.postDataJSON().event === 'dialstudio:subject-write';
  a.on('request', req => { if (isWrite(req)) writes.push(req); });
  await stage(b).locator('canvas').click();
  const unsent = await drag(a, 'Size', [76]);
  await b.keyboard.press('r');
  await check(tabs, [8, 62, 0, 32]);
  await a.waitForTimeout(300);
  assert.equal(writes.length, 0, 'outgoing tuning was still unsent');
  await click(a, 'Previous');
  await check(tabs, [7, unsent, 0, 32]);
  console.log('Unsent drag recovered only on selecting its original Seed.');

  // Delay a genuine sibling-only write after it has left A. The unchanged
  // Paper file would pass a comparison of its own base alone.
  await a.locator('[data-dialstudio-subjects] [data-subject="paper"]').click();
  const gate = Promise.withResolvers();
  const held = a.waitForRequest(isWrite);
  await a.route('**/__dialstudio/write', async route => {
    if (isWrite(route.request())) {
      await gate.promise;
    }
    await route.continue();
  });
  const late = await drag(a, 'Gap', [66]);
  const request = await held;
  assert.deepEqual(request.postDataJSON().data.edits.map(edit => edit.subject), ['paper']);
  await stage(a).getByText([7, unsent, 0, late].join('/'), { exact: true }).waitFor();
  await pixels(a, [7, unsent, 0, late]);
  await click(b, 'Next');
  await check(tabs, [8, 62, 0, 32]);
  const before = ['ink', 'paper'].map(key => read(key));
  gate.resolve();
  assert.equal((await request.response()).status(), 204);
  await a.unrouteAll({ behavior: 'wait' });
  await a.waitForTimeout(450);
  assert.deepEqual(['ink', 'paper'].map(key => read(key)), before);
  await check(tabs, [8, 62, 0, 32]);
  const fresh = await drag(a, 'Gap', [49]);
  await check(tabs, [8, 62, 0, fresh]);
  await undo(b);
  await check(tabs, [8, 62, 0, 32]);
  await redo(b);
  await check(tabs, [8, 62, 0, fresh]);
  cli('set', 'ink.pattern', '6');
  await check(tabs, [6, 62, 0, 32]);
  await stage(a).locator('canvas').click();
  await a.keyboard.press('r');
  await check(tabs, [7, unsent, 0, late]);
  await a.keyboard.press('r');
  await check(tabs, [8, 62, 0, fresh]);
  console.log('Real delayed POST returned 204. Both files unchanged, subsequent edit and drafts intact.');

  // On the same Seed, preserve the local control and the concurrent command.
  const concurrent = await drag(a, 'Gap', [65]);
  cli('set', 'ink.size', '48');
  await check(tabs, [8, 48, 0, concurrent]);

  // Stop the actual proxy. The CLI is now the only writer. Restart on
  // the original port so both EventSources reconnect to the same files.
  const port = Number(new URL(proxy.origin).port);
  await proxy.close();
  proxy = null;
  const offline = await drag(a, 'Gap', [82]);
  await stage(a).getByText([8, 48, 0, offline].join('/'), { exact: true }).waitFor();
  await a.waitForTimeout(350);
  assert.equal(read('paper').values.gap, concurrent);
  cli('set', 'paper.gap', '19', 'ink.pattern', '9', 'ink.size', '58');
  proxy = await startDevProxy({ root: project, serve: project, port });
  await check(tabs, [9, 58, 0, 19]);
  await a.waitForTimeout(400);
  await check(tabs, [9, 58, 0, 19]);
  await click(a, 'Previous');
  await check(tabs, [8, 48, 0, offline]);
  await b.reload();
  await check(tabs, [8, 48, 0, offline]);
  assert.deepEqual(fs.readdirSync(dir('print')).filter(name => !name.startsWith('.')).sort(), ['ink.json', 'paper.json']);
  assert.deepEqual(Object.keys(read('ink')).sort(), ['declared', 'defaults', 'structure', 'values']);
  assert.deepEqual(Object.keys(read('paper')).sort(), ['declared', 'defaults', 'values']);
  console.log('Same-Seed merge, proxy outage, offline CLI, reconnect and fresh page passed.');

  // The request has reached the host while another publisher owns the
  // Work. Withdrawing it before release must still refuse all renames.
  const guard = fs.mkdtempSync(path.join(dir('print'), '.dialstudio-publish-' + process.pid + '-'));
  const accepted = b.waitForResponse(response => isWrite(response.request()));
  await click(b, 'Next');
  assert.equal((await accepted).status(), 204);
  listWorks(project, 'other');
  fs.rmdirSync(guard);
  await a.waitForTimeout(450);
  await check([a], [8, 48, 0, offline]);
  console.log('Queued Seed write refused after Work withdrawal.');
  // Reopen the same project through React and Vite, reading only the last
  // selection. The React button explicitly overrides size in its selection.
  await Promise.all(tabs.map(page => page.close()));
  await proxy.close();
  proxy = null;
  const manifest = path.join(project, 'dialstudio/studio.json');
  const listPrint = () => fs.writeFileSync(manifest, JSON.stringify({
    works: [{ id: 'print', title: 'Print', url: '/react.html' }],
  }));
  listPrint();
  vite = await createServer({ root: project, configFile: false, logLevel: 'error',
    server: { host: '127.0.0.1', port: 0 }, plugins: [dialkit()],
    resolve: { alias: [{ find: /^mallestudio$/, replacement: path.join(root, 'dist/index.js') }] },
  });
  await vite.listen();
  const address = vite.resolvedUrls.local[0] + '__dialstudio';
  tabs.splice(0, 2, await open(address), await open(address));
  await check(tabs, [8, 48, 0, offline]);
  await oneSelection(() => click(tabs[0], 'Next print'), [9, 52, 0, 32]);
  await oneSelection(() => undo(tabs[1]), [8, 48, 0, offline]);
  await oneSelection(() => redo(tabs[1]), [9, 52, 0, 32]);
  fs.writeFileSync(manifest, '{"works":');
  await click(tabs[0], 'Next print');
  await tabs[0].waitForTimeout(350);
  await check([tabs[1]], [9, 52, 0, 32]);
  listPrint();
  await check(tabs, [10, 52, 0, 32]);
  console.log('React, Vite, explicit override, both stages, manifest recovery passed.');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await vite?.close();
  await proxy?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
