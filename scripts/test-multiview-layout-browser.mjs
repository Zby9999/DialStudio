// Exercise packing on the actual workbench, with the vendored plain JS site.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startDevProxy } from '../dist/host/index.js';
import { until } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'multiview-layout-'));
const manifest = path.join(project, 'dialstudio/studio.json');
const desktop = { width: 1280, height: 800 };
const narrow = { width: 390, height: 830 };
const errors = [];
let browser, proxy, page;

const near = (actual, expected, tolerance = 0.1) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should be near ${expected}`);

// Extend each button by one gutter to the right and below. Together the
// extended rectangles must fill the board exactly once, even at T junctions.
async function checkBoard(ratios, viewport = desktop) {
  const works = ratios.map((ratio, i) => ({ id: 'w' + i, title: 'W' + i, url: '/', aspect: ratio + ':1' }));
  fs.writeFileSync(manifest, JSON.stringify({ works }));
  await page.setViewportSize(viewport);
  await page.goto(proxy.workbench, { waitUntil: 'domcontentloaded' });
  const board = page.getByRole('region', { name: 'Multiview' });
  await board.waitFor();
  const { width, height } = viewport;
  const rects = await board.getByRole('button').evaluateAll(nodes => nodes.map(button => ({
    ...button.getBoundingClientRect().toJSON(), image: button.firstElementChild.getBoundingClientRect().toJSON(),
    title: button.textContent,
  })));
  assert.equal(rects.length, ratios.length);
  const scale = (rects[0].height - rects[0].image.height) / 21;
  const gap = (width < 515 ? 8 : 12) * scale;
  assert.ok(scale > 0 && scale < 1.001);
  const units = [];
  let area = 0;
  for (const [i, a] of rects.entries()) {
    assert.equal(a.title, 'W' + i);
    near(a.image.width, a.image.height * ratios[i]);
    assert.ok(a.image.width > 0 && a.image.height > 0);
    assert.ok(a.x >= 0 && a.y >= 0 && a.right <= width && a.bottom <= height);
    units.push(Math.sqrt(a.image.width * a.image.height));
    area += (a.width + gap) * (a.height + gap);
    for (const b of rects.slice(0, i)) {
      assert.ok(Math.max(a.x - b.right, b.x - a.right, a.y - b.bottom, b.y - a.bottom) > gap - 0.1);
    }
  }
  const left = Math.min(...rects.map(a => a.x)), right = Math.max(...rects.map(a => a.right));
  const top = Math.min(...rects.map(a => a.y)), bottom = Math.max(...rects.map(a => a.bottom));
  near(left + right, width);
  near(top + bottom, height);
  near(area / ((right - left + gap) * (bottom - top + gap)), 1, 0.001);
  const spread = Math.max(...units) / Math.min(...units);
  const fill = (right - left) * (bottom - top) / (width * height);
  console.log(width, height, ratios.length, 'Works, linear size ratio', spread.toFixed(3), 'fill', fill.toFixed(3));
  assert.ok(spread < 1.85, 'no oversized or tiny outlier');
  assert.ok(fill > 0.45, 'use the viewport');
}

try {
  fs.cpSync(path.join(root, 'scripts/fixtures/vanilla-host'), project, { recursive: true });
  const vendor = path.join(project, 'vendor/mallestudio');
  fs.mkdirSync(vendor, { recursive: true });
  fs.mkdirSync(path.dirname(manifest));
  for (const asset of ['browser.global.js', 'styles.css']) {
    fs.copyFileSync(path.join(root, 'dist/vanilla', asset), path.join(vendor, asset));
  }
  fs.appendFileSync(path.join(project, 'app.js'), `
    if (location.search === '?poster') {
      const aspect = DialKit.setStageAspect('4:5');
      const button = document.createElement('button');
      button.textContent = 'Use original aspect';
      button.onclick = () => aspect.destroy();
      document.body.append(button);
    }`);
  proxy = await startDevProxy({ root: project, serve: project });
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  page = await browser.newPage({ viewport: desktop });
  page.on('pageerror', e => errors.push(e.message));
  const mixed = [1.6, 16 / 9, 1, 9 / 16, 4 / 3, 21 / 9];
  for (const ratios of [
    [16 / 9], [9 / 16, 1, 16 / 9], Array(12).fill(16 / 9),
    [...Array(16).fill(9 / 16), 1.6, 16 / 9, 1], [3, ...Array(16).fill(1)],
    Array.from({ length: 64 }, (_, i) => 0.48 + 2 * i / 64),
    [...mixed, ...mixed, ...mixed, ...mixed],
  ]) await checkBoard(ratios);
  await checkBoard(mixed, narrow);
  const dense = Array.from({ length: 240 }, (_, i) => 0.48 + 2 * i / 240);
  await checkBoard(dense, narrow);
  const started = [];
  let peak = 0;
  page.on('framenavigated', frame => {
    if (frame.parentFrame() === page.mainFrame()) {
      peak = Math.max(peak, page.frames().filter(f => f.parentFrame() === page.mainFrame() && f.url().startsWith('http')).length);
    }
  });
  page.on('request', request => {
    const match = request.url().match(/\/subjects\/(w\d+)$/);
    if (match) started.push(match[1]);
  });
  await checkBoard(dense);
  const nearest = await page.locator('.dialstudio-multiview-work').evaluateAll(buttons => buttons.map(b => {
    const box = b.getBoundingClientRect();
    return { id: b.dataset.work, distance: Math.hypot(box.x + box.width / 2 - innerWidth / 2, box.y + box.height / 2 - innerHeight / 2) };
  }).sort((a, b) => a.distance - b.distance)[0].id);
  await until(() => started.length >= 4, 'first four captures');
  assert.ok(started.slice(0, 4).includes(nearest), 'the first group includes the centre Work');
  await page.mouse.move(1000, 420);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -110);
  await page.keyboard.up('Control');
  await page.mouse.wheel(450, 180);
  await until(async () => (await page.locator('.dialstudio-multiview-work').first().boundingBox()).x < -1000, 'zoom and pan away from the initial centre');
  const visible = await page.locator('.dialstudio-multiview-work').evaluateAll(nodes => nodes.filter(node => {
    const { left, top, right, bottom } = node.getBoundingClientRect();
    return left < innerWidth && right > 0 && top < innerHeight && bottom > 0;
  }).map(node => node.dataset.work));
  const afterPan = started.length;
  await until(() => started.length >= afterPan + 10, 'next viewport captures');
  assert.ok(started.slice(afterPan + 4, afterPan + 10).every(id => visible.includes(id)), 'next captures follow the viewport');
  assert.equal(peak, 4, 'four ordinary pages can render concurrently');
  await page.keyboard.press('Home');
  await until(() => page.locator('img[src]').count().then(n => n === dense.length), '240 real captures', 60000);
  assert.equal(await page.locator('iframe').count(), 0);
  assert.equal(fs.existsSync(path.join(project, 'dialstudio/works')), false);
  const reads = [];
  page.on('request', r => { if (r.isNavigationRequest()) reads.push(r.url()); });
  await page.getByRole('button', { name: 'W163', exact: true }).click();
  await page.getByRole('slider', { name: 'Size' }).waitFor();
  const hero = path.join(project, 'dialstudio/works/w163/hero.json');
  await until(() => fs.existsSync(hero), 'only entering the Work creates its file');
  await page.getByRole('button', { name: 'Back to Multiview' }).click();
  await until(async () => reads.length >= 2 && await page.locator('iframe').count() === 0, 'one refreshed Cover');
  assert.equal(reads.length, 2, 'only the live stage and its new Cover load');
  console.log('240 Covers complete, only 1 page recaptured on return');

  fs.writeFileSync(manifest, JSON.stringify({ works: [
    { id: 'poster', title: 'Poster', url: '/?poster', aspect: '16:9' },
  ] }));
  await page.goto(proxy.workbench);
  const img = page.getByRole('button', { name: 'Poster' }).locator('img');
  await img.waitFor();
  const box = await img.boundingBox();
  near(box.width, box.height * 4 / 5);
  await page.getByRole('button', { name: 'Poster' }).click();
  const stage = page.locator('iframe.dialstudio-stage');
  const ratio = async () => {
    const box = await stage.boundingBox();
    return box.width / box.height;
  };
  const restore = page.frameLocator('iframe.dialstudio-stage').getByRole('button', { name: 'Use original aspect' });
  await restore.waitFor();
  near(await ratio(), 4 / 5, 0.001);
  await restore.click();
  await until(async () => Math.abs(await ratio() - 16 / 9) < 0.001, 'the manifest aspect returns');
  assert.deepEqual(errors, []);
  console.log('Page aspect takes priority in the Cover and stage, removal restores the manifest aspect');
} finally {
  await browser?.close();
  await proxy?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
