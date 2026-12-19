// Compare a moving print on the plain-site proxy, then browse a two-Subject print there and on React/Vite.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { dialkit } from '../dist/vite/index.js';
import { startDevProxy } from '../dist/host/index.js';
import { dialstudio, until } from './lib/host-checks.mjs';
import { dragSize, printColors } from './lib/studio-workbench.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'variants-'));
const work = path.join(project, 'dialstudio/works/print');
const read = id => fs.readFileSync(path.join(work, id + '.json'), 'utf8');
const cli = (...args) => dialstudio(path.join(root, 'dist/writer/cli.js'), project, ...args, '--work=print');
let browser;

async function browse(address) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, hasTouch: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(address + '?work=print');
  const stage = page.frameLocator('iframe.dialstudio-stage');
  await stage.getByText('7/62/0/32').waitFor();
  const region = page.getByRole('region', { name: 'Variants' });
  const input = region.getByRole('spinbutton');
  const strip = region.getByRole('listbox');
  const selected = strip.getByRole('option', { selected: true });
  assert.equal(await input.inputValue(), '7');
  assert.equal(await selected.getAttribute('data-seed'), '7');
  const choice = n => strip.locator('[data-seed="' + n + '"]');
  const ink = () => JSON.parse(read('ink')).values;
  const files = () => [read('ink'), read('paper')];
  const reaches = async (pattern, size = 62, palette = 0) => {
    await stage.getByText([pattern, size, palette, 32].join('/'), { exact: true }).waitFor();
    await until(async () => ink().pattern === pattern && ink().size === size &&
      JSON.parse(read('paper')).values.palette === palette && await input.inputValue() === String(pattern) &&
      await selected.getAttribute('data-seed') === String(pattern), 'selection, tuning and files agree on ' + pattern);
  };
  const enter = async value => {
    await input.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(String(value));
    await page.keyboard.press('Enter');
  };
  // Decode actual Cover pixels. The upper left of the print has the Paper's blue
  // channel. The large centre dot carries the Ink's size in its green channel.
  const picture = (seed, size, palette) => until(async () => {
    const [blue, green] = await printColors(choice(seed));
    return Math.abs(blue - (80 + palette)) < 10 && Math.abs(green - size) < 12;
  }, 'Cover ' + seed + ' must show size ' + size + ' and palette ' + palette);
  await reaches(7);
  cli('batch', JSON.stringify([['label', 'ink.pattern', '图案'], ['hint', 'ink.pattern', '选择图案']]));
  await region.getByRole('spinbutton', { name: '图案' }).hover();
  await page.getByText('选择图案', { exact: true }).waitFor();
  await page.mouse.move(20, 100);
  await picture(8, 62, 0);
  await choice(8).hover();
  const peek = page.frameLocator('iframe[data-dialstudio-peek]');
  await peek.getByText('8/62/0/32').waitFor();
  const firstPreview = await peek.locator('canvas').screenshot();
  cli('set', 'paper.palette', '110');
  await reaches(7, 62, 110);
  await picture(7, 62, 110);
  await picture(8, 62, 110);
  await peek.getByText('8/62/110/32').waitFor();
  assert.notDeepEqual(await peek.locator('canvas').screenshot(), firstPreview);
  await page.mouse.move(20, 100);
  await page.locator('iframe[data-dialstudio-peek]').waitFor({ state: 'detached' });
  await reaches(7, 62, 110);
  await page.keyboard.press('ControlOrMeta+z');
  await reaches(7);
  await picture(8, 62, 0);

  // A focused field must not undo a selection made elsewhere on blur.
  await input.click();
  cli('set', 'ink.pattern', '6');
  await stage.getByText('6/62/0/32').waitFor();
  await page.keyboard.press('Tab');
  await reaches(6);
  await page.keyboard.press('ControlOrMeta+z');
  await reaches(7);

  const tuned = await dragSize(page, .90);
  await reaches(7, tuned);
  await picture(7, tuned, 0);
  await picture(8, 62, 0);
  const before = files();
  const canvas = stage.locator('canvas');
  const original = await canvas.screenshot();
  await choice(8).hover();
  await peek.getByText('8/62/0/32').waitFor();
  assert.notDeepEqual(await peek.locator('canvas').screenshot(), original);
  assert.equal(await input.inputValue(), '7');
  assert.deepEqual(files(), before);
  assert.equal(await page.locator('iframe[data-dialstudio-preview]').count(), 2);
  await page.mouse.move(20, 100);
  await page.locator('iframe[data-dialstudio-peek]').waitFor({ state: 'detached' });
  assert.deepEqual(await canvas.screenshot(), original);
  assert.deepEqual(files(), before);
  const undo = () => page.keyboard.press('ControlOrMeta+z');
  const redo = () => page.keyboard.press('ControlOrMeta+Shift+z');
  await undo();
  await reaches(7);
  await redo();
  await reaches(7, tuned);

  await choice(8).click();
  await reaches(8);
  await undo();
  await redo();
  const smaller = await dragSize(page, .34);
  await enter(7);
  await reaches(7, tuned);
  await picture(8, smaller, 0);
  await enter(8);
  await reaches(8, smaller);
  await page.getByRole('button', { name: 'Back to Multiview' }).click();
  const gallery = page.getByRole('region', { name: 'Multiview' });
  await gallery.getByRole('button', { name: 'Print', exact: true }).click();
  await reaches(8, smaller);
  await enter(7);
  await reaches(7, tuned);
  await page.locator('[data-subject="paper"]').click();
  await until(async () => await input.inputValue() === '0', 'Paper Seed selected');
  await page.locator('[data-subject="ink"]').click();
  await reaches(7, tuned);

  const pitch = (await choice(8).boundingBox()).x - (await selected.boundingBox()).x;
  await strip.hover();
  await page.mouse.wheel(pitch * 2, 0);
  await reaches(9);
  const line = await strip.boundingBox();
  const y = line.y + line.height / 2;
  await page.mouse.move(500, y);
  await page.mouse.down();
  await page.mouse.move(500 - pitch * 3, y, { steps: 14 });
  await page.mouse.up();
  await reaches(12);
  await undo();
  await reaches(9);
  await redo();
  await reaches(12);
  assert.ok(Math.abs((await selected.boundingBox()).x - line.x) < 6);
  assert.ok(await page.locator('iframe[data-dialstudio-preview]').count() <= 1);
  await page.keyboard.press('ArrowLeft');
  await reaches(11);
  await region.getByRole('button', { name: 'Randomize' }).click();
  const random = Number(await input.inputValue());
  assert.notEqual(random, 11);
  await reaches(random);
  await undo();
  await reaches(11);
  console.log('CLI metadata, per-Subject Covers, read-only hover, drafts, re-entry, wheel, drag, keys and Randomize passed.');
  await page.setViewportSize({ width: 390, height: 844 });
  await input.tap();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('-2147483648');
  await page.keyboard.press('Enter');
  await stage.getByText('-2147483648/62/0/32').waitFor();
  await until(() => JSON.parse(read('ink')).values.pattern === -2147483648, 'signed input saved on mobile');
  await reaches(-2147483648);
  cli('label', 'ink.pattern', '随机图案的编号');
  await region.getByRole('spinbutton', { name: '随机图案的编号' }).waitFor();
  await page.setViewportSize({ width: 320, height: 760 });
  await input.tap();
  assert.ok(await input.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'the full signed number fits beside a long label');
  await page.keyboard.press('Escape');
  await reaches(-2147483648);
  const touch = await page.context().newCDPSession(page);
  const first = await selected.boundingBox();
  const swipe = async (type, x) => touch.send('Input.dispatchTouchEvent', {
    type, touchPoints: x === undefined ? [] : [{ x, y: first.y + 20 }],
  });
  await swipe('touchStart', 200);
  await swipe('touchMove', 200 - first.width - 6);
  await swipe('touchEnd');
  await reaches(-2147483647);
  await page.keyboard.press('ControlOrMeta+z');
  await reaches(-2147483648);
  await selected.tap();
  await page.keyboard.press('ArrowLeft');
  await reaches(2147483647);
  await page.reload();
  await reaches(2147483647);
  for (let seed = 1; seed <= 12; seed++) {
    await enter(seed);
    assert.ok(await page.locator('iframe[data-dialstudio-preview]').count() <= 1);
  }
  await reaches(12);
  await page.setViewportSize({ width: 1280, height: 900 });
  await picture(12, 62, 0);
  assert.deepEqual(errors, []);
  await page.close();
}

// The paused print has a black stripe every 9 pixels for the selection, and
// every 2, 3 or 4 pixels for Seeds 8, 9 and 10. Check the drawing and badge
// together on every frame, including frames spent waiting for the next page.
async function sweepPreviews(page, picture, original, paused) {
  const strip = page.getByRole('listbox', { name: 'Seed variants' });
  const boxes = await Promise.all([7, 8, 9, 10].map(seed => strip.locator('[data-seed="' + seed + '"]').boundingBox()));
  const x = boxes.map(box => box.x + box.width / 2);
  const y = boxes[0].y + 20;
  const move = (index, steps = 1) => page.mouse.move(x[index], y, { steps });
  const peek = page.locator('[data-dialstudio-peek]');
  const badge = page.locator('.dialstudio-view-tools > span');
  const restored = async () => {
    await peek.waitFor({ state: 'detached' });
    assert.equal(await badge.count(), 0);
    assert.ok(original.equals(await picture()), 'exit restores the selected print');
  };

  // A quick pass must not even start loading a hover page.
  await page.evaluate(() => {
    window.starts = 0;
    window.watch = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.matches?.('iframe[data-dialstudio-preview]')) window.starts++;
      }
    });
    window.watch.observe(document.querySelector('.dialstudio-stage-frame'), { childList: true });
  });
  await move(1);
  await page.waitForTimeout(40);
  await page.mouse.move(20, 100);
  await page.waitForTimeout(110);
  assert.equal(await page.evaluate(() => { window.watch.disconnect(); return window.starts; }), 0);
  await restored();

  await move(1);
  await page.getByText('Preview Seed 008', { exact: true }).waitFor();
  const first = await picture();
  assert.ok(!first.equals(original));
  await page.evaluate(() => {
    const badge = document.querySelector('.dialstudio-view-tools > span');
    const samples = window.samples = [];
    const visible = el => el?.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    function sample() {
      const frame = document.querySelector('[data-dialstudio-peek]');
      const canvas = frame?.contentDocument.querySelector('canvas');
      const row = canvas?.getContext('2d').getImageData(0, 0, 10, 1).data;
      const pitch = row && [2, 3, 4, 9].find(step => row.every((channel, index) =>
        channel === (index % 4 === 3 || Math.floor(index / 4) % step ? 255 : 0)));
      samples.push({ frame: visible(frame), badge: visible(badge), caption: badge.textContent, pitch });
      window.sampling = requestAnimationFrame(sample);
    }
    sample();
  });

  // The buttons extend 3px on each side into the 6px visual gap. Also
  // cross the bare strip below them, where the pointer has no Seed target.
  const line = await strip.boundingBox();
  const gap = (x[1] + x[2]) / 2;
  await page.mouse.move(gap, y, { steps: 10 });
  const [crossing] = await Promise.all([picture(), move(2, 10)]);
  await page.getByText('Preview Seed 009', { exact: true }).waitFor();
  assert.equal(await peek.contentFrame().locator('output').innerText(), paused.replace('7 /', '9 /'));
  const second = await picture();
  assert.ok(!second.equals(first) && !second.equals(original));
  assert.ok(crossing.equals(first) || crossing.equals(second), 'only a complete preview is visible between Covers');
  await page.mouse.move(gap, line.y + line.height - 1, { steps: 6 });
  assert.ok(await strip.evaluate(el => el.matches(':hover') && !el.querySelector('[data-seed]:hover')));
  const overGap = await picture();
  await move(1, 6);
  await page.getByText('Preview Seed 008', { exact: true }).waitFor();

  // Hold the real request for 9 until 10 is on screen. A superseded
  // page must not reclaim the stage, even if it finishes last.
  let delayed;
  await page.route('**/moving.html*', route => { delayed = route; }, { times: 1 });
  await move(2);
  await until(() => !!delayed, 'Seed 9 starts loading');
  await move(3, 2);
  await page.getByText('Preview Seed 010', { exact: true }).waitFor();
  await delayed.continue();
  await page.waitForTimeout(200);
  assert.equal(await peek.contentFrame().locator('output').innerText(), paused.replace('7 /', '10 /'));
  const samples = await page.evaluate(() => {
    cancelAnimationFrame(window.sampling);
    return window.samples;
  });
  assert.ok(samples.length >= 20);
  assert.equal(samples.filter(s => !s.frame || !s.badge).length, 0, 'frames missing the preview or its badge');
  assert.ok(second.equals(overGap), 'the last print remains over the bare strip');
  const lastSwitch = samples.findIndex(s => s.pitch === 4);
  assert.ok(lastSwitch >= 0 && samples.slice(lastSwitch).every(s => s.pitch === 4), 'Seed 10 stays visible');
  for (const { caption, pitch } of samples) {
    assert.ok([2, 3, 4].includes(pitch), 'no blank or selected print during the sweep');
    assert.equal(caption, 'Preview Seed ' + String(pitch + 6).padStart(3, '0'));
  }
  await move(0);
  await restored();
  await move(1);
  await peek.waitFor();
  await move(2);
  await page.mouse.move(20, 100);
  await restored();
}

async function compareMotion(address, deviceScaleFactor) {
  const page = await browser.newPage({ viewport: { width: 1459, height: 938 }, deviceScaleFactor });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.goto(address + '?work=print');
  const stage = page.locator('iframe.dialstudio-stage');
  const peek = page.locator('iframe[data-dialstudio-peek]');
  const live = stage.contentFrame().locator('output');
  const preview = peek.contentFrame().locator('output');
  const strip = page.getByRole('region', { name: 'Variants' });
  const next = strip.locator('[data-seed="8"]');
  const selected = () => strip.getByRole('spinbutton').inputValue();
  const saved = () => JSON.parse(read('stripes')).values.pattern;
  await next.locator('img').waitFor();
  const box = await stage.boundingBox();
  assert.equal(box.x % 1, .5, 'the centred stage starts on a half CSS pixel');
  // Compare the displayed artwork below the preview badge, including the fine stripes.
  const clip = { x: Math.ceil(box.x) + 64, y: box.y + 64, width: 760, height: 440 };
  const picture = () => page.screenshot({ clip });
  const track = await page.locator('[data-playbar=track]').boundingBox();
  const y = track.y + track.height / 2;
  await page.mouse.move(track.x + track.width / 5, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width / 2, y, { steps: 8 });
  await page.mouse.up();
  await live.click();
  const paused = await live.innerText();
  assert.match(paused, /^7 \/ (4\.99|5\.00)/);
  const original = await picture();
  const modified = () => fs.statSync(path.join(work, 'stripes.json')).mtimeMs;
  const stamp = modified();
  const before = read('stripes');
  await sweepPreviews(page, picture, original, paused);
  await next.hover();
  await peek.waitFor();
  const first = await preview.innerText();
  const hovered = await picture();
  await page.waitForTimeout(200);
  assert.ok(hovered.equals(await picture()), 'paused artwork stays still');
  assert.equal(await preview.innerText(), first, 'hover stays paused');
  assert.equal(first, paused.replace('7 /', '8 /'), 'preview draws the same nonzero time');
  assert.equal(await live.innerText(), paused);
  assert.equal(await selected(), '7');
  assert.equal(read('stripes'), before);
  assert.ok(!hovered.equals(original), 'the other Seed is visible');
  await page.mouse.move(20, 100);
  await peek.waitFor({ state: 'detached' });
  assert.ok(original.equals(await picture()), 'exit reveals the unchanged live drawing');
  assert.equal(read('stripes'), before);
  assert.equal(modified(), stamp, 'hover and exit leave the file untouched');
  await next.hover();
  await peek.waitFor();
  await next.click();
  await peek.waitFor({ state: 'detached' });
  await until(async () => saved() === 8 && await selected() === '8', 'selection persisted');
  assert.equal(await live.innerText(), first);
  assert.deepEqual(JSON.parse(read('stripes')).values, { pattern: 8, size: 32, pitch: 2 });
  assert.ok(hovered.equals(await picture()), 'selecting the preview preserves every displayed pixel');
  await page.keyboard.press('ControlOrMeta+z');
  await until(async () => saved() === 7 && await selected() === '7', 'one undo restores the original');
  await live.click();
  await next.hover();
  await peek.waitFor();
  await page.keyboard.press('Space');
  // Read both captions in one frame while playing.
  await until(() => page.evaluate(() => {
    const caption = selector => document.querySelector(selector).contentDocument.querySelector('output').value;
    const time = caption('iframe.dialstudio-stage').split(' / ')[1];
    return Number(time) > 5.2 && caption('iframe[data-dialstudio-peek]') === '8 / ' + time;
  }), 'hover follows playback');
  await page.keyboard.press('Space');
  const stopped = await live.innerText();
  assert.equal(await preview.innerText(), stopped.replace('7 /', '8 /'));
  await page.mouse.move(20, 100);
  await peek.waitFor({ state: 'detached' });
  assert.equal(await live.innerText(), stopped);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await until(async () => saved() === 8 && await selected() === '8', 'hover preserves redo');
  assert.deepEqual(errors, []);
  console.log('Preview matches selection at', first, 'and follows play and pause at', stopped, 'DPR', deviceScaleFactor);
  await page.close();
}

try {
  fs.cpSync(path.join(root, 'scripts/fixtures/seed'), project, { recursive: true });
  fs.copyFileSync(path.join(root, 'dist/vanilla/browser.global.js'), path.join(project, 'vendor.js'));
  fs.copyFileSync(path.join(root, 'dist/vanilla/styles.css'), path.join(project, 'styles.css'));
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const [url, scale] of [['/moving.html', 1], ['/moving.html', 2], ['/'], ['/react.html']]) {
    fs.mkdirSync(work, { recursive: true });
    fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
      works: [{ id: 'print', title: 'Print', url }],
    }));
    const server = url !== '/react.html' ? await startDevProxy({ root: project, serve: project }) : await createServer({
      root: project, configFile: false, logLevel: 'error', plugins: [dialkit()],
      server: { host: '127.0.0.1', port: 0 },
      resolve: { alias: [{ find: /^mallestudio$/, replacement: path.join(root, 'dist/index.js') }] },
    });
    try {
      if (!server.workbench) await server.listen();
      if (scale) await compareMotion(server.workbench, scale);
      else await browse(server.workbench ?? server.resolvedUrls.local[0] + '__dialstudio');
      console.log('Variants passed on', url);
    } finally {
      await server.close();
    }
    fs.rmSync(work, { recursive: true });
  }
} finally {
  await browser?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
