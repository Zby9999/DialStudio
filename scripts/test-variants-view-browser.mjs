// The standalone Variants view with a synthetic Work. The parent echoes each selection
// immediately, just as the live store does, and owns every Cover's contents.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = resolve(import.meta.dirname, '..');
const scratch = await mkdtemp(join(tmpdir(), 'variants-view-'));
const entry = `
  import { createVariants, variantsStyles } from './src/workbench/variants';
  const style = document.createElement('style');
  style.textContent = variantsStyles;
  document.head.append(style);
  let aspect = 1;
  const log = window.log = { events: [], renders: 0, disposed: 0, peek: null };
  const view = window.view = createVariants(document, {
    select(seed) {
      log.events.push(seed);
      view.update(seed, aspect);
    },
    gesture(active) { log.events.push(active); },
    preview(seed) { log.peek = seed; },
    render(seed, frame) {
      log.renders++;
      const canvas = document.createElement('canvas');
      canvas.dataset.picture = seed;
      frame.append(canvas);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'hsl(' + seed * 47 + ' 35% 35%)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return () => { log.disposed++; canvas.remove(); };
    }
  });
  window.show = (seed, ratio = 1) => view.update(seed, aspect = ratio);
  show(-2);
  document.body.append(view.element);
`;

let browser;
try {
  await build({ stdin: { contents: entry, resolveDir: root }, bundle: true, outfile: join(scratch, 'view.js') });
  const theme = await readFile(join(root, 'src/styles/theme.css'), 'utf8');
  const html = join(scratch, 'index.html');
  await writeFile(html, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
    <style>${theme.replace(/^@import.*$/m, '')} body { margin: 0; }</style><body><script src="view.js"></script>`);
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1080, height: 720 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(pathToFileURL(html).href);
  page.setDefaultTimeout(3500);
  const strip = page.getByRole('listbox');
  const cards = page.getByRole('option');
  const selected = page.getByRole('option', { selected: true });
  const field = page.getByRole('spinbutton', { name: 'Seed' });
  const fold = page.getByRole('button', { name: 'Variants' });
  const events = () => page.evaluate(() => log.events.splice(0));
  const checkCovers = async () => {
    const live = await page.evaluate(() => log.renders - log.disposed);
    assert.equal(live, await cards.count());
    assert.equal(live, await strip.locator('canvas').count());
  };
  const expectSeed = async seed => {
    assert.equal(await field.inputValue(), String(seed));
    assert.equal(await selected.getAttribute('data-seed'), String(seed));
    assert.equal(await strip.getAttribute('aria-activedescendant'), await selected.getAttribute('id'));
    assert.equal(await selected.locator('canvas').getAttribute('data-picture'), String(seed));
  };
  await expectSeed(-2);
  assert.deepEqual((await cards.allTextContents()).slice(0, 5), ['−002', '−001', '000', '001', '002']);
  assert.equal(await cards.count(), 13);
  assert.equal((await selected.boundingBox()).x, 8);
  await checkCovers();
  await page.getByRole('heading', { name: 'Variants' }).click();
  assert.ok(await strip.isVisible());
  await fold.hover();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[aria-expanded]')).backgroundColor === 'rgb(58, 65, 75)');
  await fold.click();
  assert.equal(await fold.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('canvas').count(), 0);
  await checkCovers();

  for (const invalid of ['-2147483649', '2147483648', '1.5', '']) {
    await field.fill(invalid);
    await field.press('Enter');
    assert.equal(await field.inputValue(), '-2');
  }
  await field.fill('99');
  await field.press('Escape');
  assert.deepEqual(await events(), []);
  await field.fill('2147483647');
  await field.press('Enter');
  await fold.click();
  await expectSeed(2147483647);
  await strip.press('ArrowRight');
  await expectSeed(-2147483648);
  assert.equal(await selected.textContent(), '−2147483648');
  await strip.press('ArrowLeft');
  await expectSeed(2147483647);
  assert.deepEqual(await events(), [2147483647, -2147483648, 2147483647]);

  await fold.click();
  await page.getByRole('button', { name: 'Randomize' }).click();
  const [random] = await events();
  assert.equal(random, random | 0);
  assert.notEqual(random, 2147483647);
  assert.equal(await field.inputValue(), String(random));
  await field.fill('-4');
  await field.press('Tab');
  await fold.click();
  await expectSeed(-4);
  assert.deepEqual(await events(), [-4]);

  await cards.nth(3).hover();
  await page.waitForFunction(() => log.peek === -1);
  await expectSeed(-4);
  await page.mouse.move(0, 0);
  assert.equal(await page.evaluate(() => log.peek), null);
  assert.deepEqual(await events(), []);
  await cards.nth(4).click();
  await expectSeed(0);
  assert.deepEqual(await events(), [0]);
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => log.peek), null);
  await page.keyboard.press('ArrowRight');
  await expectSeed(1);
  assert.deepEqual(await events(), [1]);

  const { y, width } = await selected.boundingBox();
  const step = width + 6;
  const row = y + 18;
  await page.mouse.move(680, row);
  await page.mouse.down();
  await page.mouse.move(680 - step * 1.25, row);
  await expectSeed(2);
  const shifted = (await selected.boundingBox()).x;
  assert.ok(Math.abs(shifted - (8 - step * .25)) <= 1);
  const count = await cards.count();
  const renders = await page.evaluate(() => log.renders);
  await page.evaluate(() => view.refresh());
  assert.equal(await page.evaluate(() => log.renders), renders + count);
  assert.equal((await selected.boundingBox()).x, shifted);
  await page.mouse.move(680 - step * 3.25, row);
  await expectSeed(4);
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('[aria-selected=true]').getBoundingClientRect().x === 8);
  assert.deepEqual(await events(), [true, 2, 4, false]);
  assert.equal(await page.evaluate(() => log.peek), null);
  await checkCovers();

  await page.mouse.wheel(-step * 2, 0);
  await page.waitForFunction(() => log.events.includes(2));
  await page.mouse.wheel(0, -step * 4);
  await page.waitForFunction(() => log.events.at(-1) === false);
  await expectSeed(-2);
  assert.deepEqual(await events(), [true, 2, -2, false]);
  await page.mouse.wheel(86000000, 0);
  await page.waitForFunction(() => log.events.at(-1) === false);
  await expectSeed(999998);
  assert.deepEqual(await events(), [true, 999998, false]);
  assert.equal(await cards.count(), 13);
  await checkCovers();

  await page.evaluate(() => show(3, 9/16));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.waitForFunction(() => document.querySelectorAll('canvas').length === 7);
  const portrait = await selected.locator('canvas').boundingBox();
  assert.equal(portrait.width / portrait.height, 9/16);
  await page.touchscreen.tap(15, 15);
  assert.ok(await strip.isVisible());
  const button = await fold.boundingBox();
  await page.touchscreen.tap(button.x - 3, button.y + button.height / 2);
  assert.ok(await strip.isVisible());
  assert.deepEqual(await events(), []);
  await cards.nth(2).tap();
  await expectSeed(5);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: x === undefined ? [] : [{ x, y: portrait.y + 20 }],
  });
  await touch('touchStart', 50);
  await touch('touchMove', 153);
  await touch('touchEnd');
  await expectSeed(3);
  assert.deepEqual(await events(), [5, true, 3, false]);
  await touch('touchStart', 130);
  await touch('touchCancel');
  assert.deepEqual(await events(), []);
  await page.evaluate(() => show(32, 16/9));
  const landscape = await selected.locator('canvas').boundingBox();
  assert.ok(Math.abs(landscape.width / landscape.height - 16/9) < .001);
  await checkCovers();

  await cards.nth(1).hover();
  await page.waitForFunction(() => log.peek === 33);
  await page.evaluate(() => view.element.remove());
  await page.waitForFunction(() => log.peek === null && log.renders === log.disposed);
  await page.evaluate(() => { view.refresh(); view.destroy(); });
  assert.equal(await page.evaluate(() => log.renders - log.disposed), 0);
  assert.deepEqual(await events(), []);

  // Mount after the initial update, then disconnect before any parent echo.
  await page.reload();
  await expectSeed(-2);
  await cards.nth(1).hover();
  await page.waitForFunction(() => log.peek === -1);
  await page.evaluate(() => view.element.remove());
  await page.waitForFunction(() => log.peek === null && log.renders === log.disposed);
  await page.evaluate(() => view.refresh());
  assert.equal(await page.evaluate(() => log.renders - log.disposed), 0);

  // Losing the view mid-drag closes the gesture once and never activates the pressed Cover.
  await page.reload();
  const cover = await selected.boundingBox();
  await page.mouse.move(240, cover.y + 20);
  await page.mouse.down();
  await page.mouse.move(165, cover.y + 20);
  await expectSeed(-1);
  await page.evaluate(() => view.destroy());
  await page.mouse.up();
  assert.deepEqual(await events(), [true, -1, false]);
  assert.equal(await page.evaluate(() => log.renders - log.disposed), 0);
  assert.deepEqual(errors, []);
  console.log('Variants view: controls, signed Seeds, hover, drag, wheel, touch, ratios, refresh and cleanup passed.');
} finally {
  await browser?.close();
  await rm(scratch, { recursive: true, force: true });
}
