// Real Studio navigation on a scratch copy of the plain JavaScript example.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { dialkit } from '../dist/vite/index.js';
import { dialstudio, until } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'multiview-'));
const manifest = path.join(project, 'dialstudio/studio.json');
const base = '/design/';
const url = base + 'index.html?design=print#top';
const file = id => path.join(project, 'dialstudio/works', id, 'vanilla-card.json');
const value = id => JSON.parse(fs.readFileSync(file(id))).values.brightness;
const set = (id, n) => dialstudio(path.join(root, 'dist/writer/cli.js'), project, 'set', 'vanilla-card.brightness', String(n), '--work', id);
const works = ['a', 'b', 'c'].map((id, i) => ({ id, title: id.toUpperCase(), url, aspect: ['16:10', '3:4', '1:1'][i] }));
const write = works => fs.writeFileSync(manifest, JSON.stringify({ works }));
const near = (actual, expected, tolerance = 0.1) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should be near ${expected}`);
const errors = [];
let browser, vite;
try {
  fs.mkdirSync(path.dirname(manifest));
  fs.cpSync(path.join(root, 'examples/vanilla'), project, { recursive: true });
  for (const asset of ['browser.global.js', 'styles.css']) {
    fs.copyFileSync(path.join(root, 'dist/vanilla', asset), path.join(project, asset));
  }
  // One brightness control drives both a CSS background and the card's canvas swatch.
  const html = path.join(project, 'index.html');
  const ink = path.join(project, 'ink.css');
  fs.writeFileSync(ink, 'body { --green: 36 }');
  fs.writeFileSync(path.join(project, 'palette.css'), '@import "./ink.css";');
  fs.writeFileSync(html, fs.readFileSync(html, 'utf8')
    .replaceAll('../../dist/vanilla/', './')
    .replace('</head>', '<link rel="stylesheet" href="./palette.css"></head>')
    .replace('<main>', '<canvas width="120" height="100" style="position:fixed;top:0;right:0"></canvas><main>')
    .replace('radius: [24', 'brightness: [100, 0, 255, 1], radius: [24')
    .replace('const p = kit.values;', `const p = kit.values;
      document.body.style.background = 'rgb(' + p.brightness + ', var(--green), 48)';
      const ctx = document.querySelector('canvas').getContext('2d');
      ctx.fillStyle = 'rgb(22, ' + p.brightness + ', 85)';
      ctx.fillRect(0, 0, 120, 100);`));
  write(works);
  vite = await createServer({ root: project, base, configFile: false, logLevel: 'error',
    plugins: [dialkit()], server: { host: '127.0.0.1', port: 0 } });
  await vite.listen();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, hasTouch: true, reducedMotion: 'reduce' });
  page.setDefaultTimeout(6000);
  page.on('pageerror', e => errors.push(e.message));
  const address = vite.resolvedUrls.local[0] + '__dialstudio';
  const stage = page.frameLocator('iframe.dialstudio-stage');
  const slider = page.getByRole('slider', { name: 'Brightness', exact: true });
  const board = page.getByRole('region', { name: 'Multiview' });
  const tile = name => board.getByRole('button', { name, exact: true });
  const back = page.getByRole('button', { name: 'Back to Multiview' });
  const files = () => works.map(({ id }) => fs.readFileSync(file(id), 'utf8'));
  for (const [id, n] of [['a', 71], ['b', 105], ['c', 130]]) {
    await page.goto(address + '?work=' + id);
    await slider.waitFor();
    await until(() => value(id) === 100, 'register ' + id);
    set(id, n);
    await until(async () => await slider.getAttribute('aria-valuenow') === String(n), 'CLI reaches ' + id);
  }
  const before = files();
  await page.goto(address);
  await board.waitFor();
  async function ready(count) {
    await until(async () => await board.locator('img').evaluateAll(images =>
      images.filter(image => image.naturalWidth && !image.hidden).length) === count, 'load ' + count + ' Covers', 30000);
  }
  await ready(3);
  assert.deepEqual(files(), before);
  assert.ok(!fs.existsSync(file('default')));
  // Decode actual compositor pixels. No writes to the workbench or the frame.
  async function pixels(name) {
    const image = await tile(name).locator('img').screenshot();
    return page.evaluate(async bytes => {
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const sample = x => [...ctx.getImageData(x, 0.085 * bitmap.height, 1, 1).data].slice(0, 3);
      return [sample(bitmap.width * 0.5), sample(bitmap.width * 0.91)];
    }, new Uint8Array(image));
  }
  async function check(name, n) {
    let actual;
    try {
      await until(async () => {
        actual = await pixels(name);
        return Math.abs(actual[0][0] - n) < 5 && Math.abs(actual[1][1] - n) < 5;
      }, name + ' shows brightness ' + n, 9500);
    } finally { console.log(name, 'expected', n, 'DOM and Canvas RGB', actual); }
  }
  await check('A', 71);
  await check('B', 105);
  await check('C', 130);
  const visits = [];
  page.on('framenavigated', frame => {
    if (frame.parentFrame() === page.mainFrame() && frame.url().startsWith('http')) visits.push(frame.url());
  });
  await page.reload();
  await ready(3);
  await check('A', 71);
  await check('B', 105);
  await check('C', 130);
  assert.deepEqual(visits, [], 'warm refresh reuses three independent Covers at one URL');
  // Vite folds a CSS import into its parent response. The top-level
  // stylesheet and all Subject files stay unchanged.
  for (const green of [130, 36, 130]) {
    visits.length = 0;
    await page.goto('about:blank');
    fs.writeFileSync(ink, 'body { --green: ' + green + ' }');
    await page.goto(address);
    await ready(3);
    for (const name of ['A', 'B', 'C']) near((await pixels(name))[0][1], green, 5);
    assert.equal(visits.length, 3, 'Vite refreshes every consumer of an imported stylesheet');
  }
  assert.deepEqual(files(), before);
  await tile('B').click();
  await slider.waitFor();
  assert.equal(await slider.getAttribute('aria-valuenow'), '105');
  assert.equal(await stage.locator('body').evaluate(body => body.ownerDocument.URL.slice(location.origin.length)), url);
  assert.equal(new URL(page.url()).searchParams.get('work'), 'b');
  set('a', 159);
  assert.equal(value('a'), 159);
  assert.deepEqual(files().slice(1), before.slice(1));
  await back.click();
  await board.waitFor();
  await check('A', 159);
  assert.deepEqual(files().slice(1), before.slice(1));
  const restored = async (name, box) => {
    await board.waitFor();
    const button = tile(name);
    assert.equal(await button.evaluate(el => el === document.activeElement), true);
    assert.deepEqual(await button.boundingBox(), box);
    assert.equal(await page.locator('iframe.dialstudio-stage').count(), 0);
  };
  const a = tile('A');
  const fit = await a.boundingBox();
  await page.mouse.move(400, 360);
  await page.mouse.wheel(37, 23);
  await until(async () => (await a.boundingBox()).x < fit.x - 36, 'two-axis pan');
  let box = await a.boundingBox();
  near(box.x, fit.x - 37);
  near(box.y, fit.y - 23);
  for (const key of ['Control', 'Meta']) {
    await page.keyboard.down(key);
    await page.mouse.wheel(0, -21);
    await page.keyboard.up(key);
    await until(async () => (await a.boundingBox()).width > box.width, key + ' wheel zoom');
    const next = await a.boundingBox();
    const factor = next.width / box.width;
    near(next.x, 400 + (box.x - 400) * factor);
    near(next.y, 360 + (box.y - 360) * factor);
    box = next;
  }
  await page.keyboard.press('Home');
  assert.deepEqual(await a.boundingBox(), fit);
  await page.keyboard.press('=');
  near((await a.boundingBox()).width, fit.width * 1.25);
  await page.keyboard.press('-');
  await page.keyboard.press('ArrowRight');
  near((await a.boundingBox()).x, fit.x - 45);
  await page.keyboard.press('0');
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...xs) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: xs.map((x, id) => ({ id, x, y: 400 })),
  });
  await touch('touchStart', 500, 700);
  await touch('touchMove', 450, 850);
  await touch('touchEnd');
  const pinched = await a.boundingBox();
  near(pinched.width, fit.width * 2);
  near(pinched.x, 650 + (fit.x - 600) * 2);
  near(pinched.y, 400 + (fit.y - 400) * 2);
  await page.keyboard.press('0');
  const arrow = a.locator('svg[data-icon="arrow-up-right"]');
  await a.hover();
  assert.equal(await arrow.evaluate(el => getComputedStyle(el.parentElement).opacity), '1');
  const x = fit.x + fit.width / 2, y = fit.y + fit.height / 2;
  await page.mouse.down();
  await page.mouse.move(x + 36, y + 18, { steps: 5 });
  await page.mouse.up();
  near((await a.boundingBox()).x, fit.x + 36, 1);
  await page.keyboard.press('=');
  const moved = await a.boundingBox();
  await a.click();
  await slider.waitFor();
  assert.equal(await slider.getAttribute('aria-valuenow'), '159');
  const button = await back.boundingBox();
  assert.equal(button.x, 8);
  assert.equal(button.y, 8);
  await back.locator('svg[data-icon="back"]').waitFor();
  await page.keyboard.press('ControlOrMeta+Backslash');
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  async function dragBrightness(from, to) {
    const track = await slider.boundingBox();
    const row = track.y + track.height / 2;
    await page.mouse.move(track.x + track.width * from / 255, row);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width * to, row, { steps: 9 });
    await page.mouse.up();
    return Number(await slider.getAttribute('aria-valuenow'));
  }
  const dragged = await dragBrightness(159, 0.8);
  assert.ok(dragged > 180);
  const reached = n => until(async () => value('a') === n &&
    JSON.parse(await stage.locator('#values').innerText()).brightness === n, 'actual page and disk reach ' + n);
  await reached(dragged);
  await stage.locator('h1').click();
  await page.keyboard.press('ControlOrMeta+z');
  await reached(159);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await reached(dragged);
  await page.keyboard.press('Escape');
  await restored('A', moved);
  await page.keyboard.press('0');
  await check('A', dragged);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await slider.waitFor();
  assert.equal(new URL(page.url()).searchParams.get('work'), 'b');
  await back.click();
  await board.waitFor();
  const b = await tile('B').boundingBox();
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await slider.waitFor();
  assert.equal(await slider.getAttribute('aria-valuenow'), '105');
  await page.goBack();
  await restored('B', b);
  console.log('Pan, pointer zoom, touch pinch/tap, drag, stage keys, undo/redo, Back, Escape, view and focus passed');

  // Leave again while A's actual recapture is loading. The old image stays
  // visible until the replacement is ready. C needs no second page load.
  const reads = [];
  page.on('request', request => {
    const name = new URL(request.url()).pathname.split('/subjects/')[1];
    if (name && name !== 'revisions.json') reads.push(name);
  });
  await tile('B').click();
  await slider.waitFor();
  set('a', 83);
  const pending = page.waitForRequest(r => r.url().endsWith('/subjects/a'));
  await back.click();
  await pending;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await slider.waitFor();
  assert.equal(await slider.getAttribute('aria-valuenow'), '105');
  assert.equal(await page.locator('iframe').count(), 1);
  await back.click();
  await restored('B', b);
  await check('A', 83);
  assert.equal(reads.filter(id => id === 'c').length, 0);
  assert.ok(reads.filter(id => id === 'a').length >= 2, 'cancelled A is captured again');
  assert.deepEqual(files().slice(1), before.slice(1));
  console.log('Interrupted refresh recovered, Subject reads', reads);

  // Enter two Works while the first batch still has many Covers to capture.
  write([...works, ...Array.from({ length: 16 }, (_, i) => ({ id: 'extra' + i, title: 'Extra ' + i, url }))]);
  await page.goto(address, { waitUntil: 'domcontentloaded' });
  await tile('A').click();
  await slider.waitFor();
  assert.equal(await slider.getAttribute('aria-valuenow'), '83');
  await back.click();
  await tile('C').click();
  await slider.waitFor();
  assert.equal(await slider.getAttribute('aria-valuenow'), '130');
  assert.ok(await page.locator('.dialstudio-multiview img:not([src])').count() > 0);
  set('a', 179);
  await page.keyboard.press('Escape');
  await ready(19);
  await check('A', 179);
  assert.deepEqual(files().slice(1), before.slice(1));
  assert.deepEqual(fs.readdirSync(path.dirname(path.dirname(file('a')))).sort(), ['a', 'b', 'c']);
  assert.equal(await page.locator('iframe').count(), 0);
  console.log('Fast first batch navigation completed all Covers without writing any unvisited Work');
  await page.goto(address + '?page=' + encodeURIComponent(url));
  await slider.waitFor();
  await until(() => value('default') === 100, 'legacy page still opens the implicit Work');
  assert.equal(await back.count(), 0);
  assert.equal(await stage.locator('body').evaluate(body => body.ownerDocument.URL.slice(location.origin.length)), url);
  fs.unlinkSync(manifest);
  await page.goto(address);
  await slider.waitFor();
  assert.equal(await board.count(), 0);
  assert.equal(await back.count(), 0);
  await stage.locator('h1').click();
  await page.keyboard.down('r');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('r');
  await until(async () => JSON.parse(await stage.locator('#values').innerText()).radius > 24 &&
    JSON.parse(fs.readFileSync(file('default'))).values.radius > 24, 'stage shortcut reaches the page and disk');
  assert.equal(value('a'), 179);
  assert.deepEqual(files().slice(1), before.slice(1));
  console.log('Legacy page link, no manifest, stage shortcut and implicit Work isolation passed');
  // Interrupt the last Work's first capture. Manifest order alone would
  // leave its edited Cover blank until all the unvisited Works are ready.
  const extra = Array.from({ length: 21 }, (_, i) => ({ id: 'extra' + i, title: 'Extra ' + i, url }));
  // Change the page address to keep this batch genuinely cold after a warm reload.
  write([...extra.slice(0, 20), works[2], works[1], extra[20], works[0]].map(work => ({ ...work, url: url + '-next' })));
  const workDirs = () => fs.readdirSync(path.dirname(path.dirname(file('a')))).sort();
  const dirs = workDirs();
  await page.goto(address, { waitUntil: 'domcontentloaded' });
  const other = await tile('C').boundingBox();
  assert.equal(await a.locator('img').getAttribute('src'), null);
  await a.click();
  await slider.waitFor();
  assert.equal(await slider.getAttribute('aria-valuenow'), '179');
  const edited = await dragBrightness(179, 0.2);
  assert.ok(edited < 80);
  await reached(edited);
  const capturing = page.waitForRequest(r => r.url().endsWith('/subjects/a'));
  await back.click();
  await capturing;
  await page.mouse.click(other.x + other.width / 2, other.y + other.height / 2);
  await slider.waitFor();
  assert.equal(await slider.getAttribute('aria-valuenow'), '130');
  assert.equal(await page.locator('[data-work="a"] img').getAttribute('src'), null);
  const alreadyReady = await page.locator('.dialstudio-multiview img:not([hidden])').count();
  reads.length = 0;
  await page.keyboard.press('Escape');
  const loaded = await page.waitForFunction(() => {
    const images = document.querySelectorAll('.dialstudio-multiview img:not([hidden])');
    if (document.querySelector('[data-work="a"] img:not([hidden])')?.naturalWidth) return images.length;
  });
  const newlyReady = await loaded.jsonValue() - alreadyReady;
  console.log('Interrupted last Work, first reads', reads.slice(0, 2), 'new Covers ready including A', newlyReady);
  assert.ok(reads.slice(0, 2).includes('a'), 'the first two reads must include the interrupted edit');
  assert.ok(newlyReady <= 4, 'the edit must appear within the first four new Covers');
  await restored('C', other);
  await check('A', edited);
  await ready(24);
  assert.equal(value('a'), edited);
  assert.deepEqual(files().slice(1), before.slice(1));
  assert.deepEqual(workDirs(), dirs);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await vite?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
