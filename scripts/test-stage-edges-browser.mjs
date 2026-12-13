// #159. Inspect the composited workbench, including the pixels just outside each frame.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startDevProxy } from '../dist/host/index.js';
import { until } from './lib/host-checks.mjs';
import { seedCover } from './lib/studio-workbench.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const { PNG } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'stage-edges-'));
const errors = [];
const backgrounds = { paper: [255, 255, 255], cream: [255, 248, 220] };

// Use the Orbit print with the canvas right up against its viewport.
function studio() {
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/seed'), project, { recursive: true });
  fs.copyFileSync(path.join(root, 'dist/vanilla/browser.global.js'), path.join(project, 'vendor.js'));
  fs.copyFileSync(path.join(root, 'dist/vanilla/styles.css'), path.join(project, 'styles.css'));
  fs.mkdirSync(path.join(project, 'dialstudio'));
  const print = fs.readFileSync(path.join(project, 'index.html'), 'utf8');
  const aspects = { portrait: '4:5', wide: '16:9', square: '1:1', fluid: undefined, paper: '4:5', cream: '1:1' };
  const works = Object.entries(aspects).map(([id, aspect]) => {
    const inset = backgrounds[id];
    const declaration = aspect ? `data-dialstudio-aspect="${aspect}"` : '';
    fs.writeFileSync(path.join(project, id + '.html'), print.replace('<meta', `<html ${declaration}>
      <style>
        body { margin: 0; overflow: hidden }
        canvas { display: block; width: 100vw; height: 100vh }
        ${inset ? 'canvas { width: 50vw; height: 50vh; margin: 25vh auto }' : ''}
        ${id === 'cream' ? 'body { background: #fff8dc }' : ''}
      </style><meta`));
    return { id, title: id, url: '/' + id + '.html', aspect };
  });
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({ works }));
  return works;
}

// Sample the Orbit print's blue paper as well as the boundary. A hidden or
// unloaded image on the dark surround must not count as a clean edge.
async function edges(page, locator, dpr, label, paper) {
  // Let the strip's ResizeObserver finish changing the available height before
  // measuring. A screenshot of the next layout needs the next layout's bounds.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const box = await locator.boundingBox();
  const { width, height, data } = PNG.sync.read(await page.screenshot());
  const { x, y, width: w, height: h } = box;
  const pixel = (u, v) => {
    const sample = 4 * (Math.floor((y + h * v) * dpr) * width + Math.floor((x + w * u) * dpr));
    return [...data.subarray(sample, sample + 3)];
  };
  const sides = [x, x + w, y, y + h].map(v => Math.round(v * dpr));
  if (paper) {
    // Stay clear of the preview badge and its shadow on a narrow screen.
    for (const [u, v] of [[.12, .5], [.88, .5], [.72, .12], [.72, .88]]) {
      assert.deepEqual(pixel(u, v), paper, label);
    }
    // Sample the first fully covered device pixel on each side. A fractional
    // last row can belong to the Variants strip. Covers have a scaled 1px keyline.
    const keyline = await locator.evaluate(el => el.tagName === 'IFRAME' ? 0 :
      el.getBoundingClientRect().width / parseFloat(getComputedStyle(el).width));
    // The inset shadow starts at the rasterized Cover edge. Its partial
    // final pixel is still part of the keyline at fractional densities.
    const inset = Math.ceil(+(keyline * dpr).toFixed(3));
    const differences = [x, x + w, y, y + h].map((edge, i) => {
      const horizontal = i >= 2;
      const from = horizontal ? sides[0] : sides[2];
      const to = horizontal ? sides[1] : sides[3];
      // Ignore sub-millipixel CDP noise at integer boundaries.
      const boundary = keyline ? sides[i] : +(edge * dpr).toFixed(3);
      const u = i % 2 ? Math.floor(boundary) - inset - 1 : Math.ceil(boundary) + inset;
      let delta = 0;
      // Keep clear of rounded corners. The Back button and preview badge
      // cast a shadow over the top left of a narrow stage.
      const start = i === 2 && !keyline ? .6 : .2;
      for (let v = Math.ceil(from + (to - from) * start); v < from + (to - from) * .85; v++) {
        const index = 4 * (horizontal ? u * width + v : v * width + u);
        for (let c = 0; c < 3; c++) delta = Math.max(delta, Math.abs(data[index + c] - paper[c]));
      }
      return delta;
    });
    console.log(label, dpr, box, paper, 'inner edge deltas', differences);
    // Allow minor JPEG and keyline antialiasing on Covers only.
    if (!differences.every(delta => delta <= (keyline ? 8 : 0))) errors.push({ label, dpr, box, differences });
    return;
  }
  const rgb = pixel(.12, .12);
  assert.ok(rgb.every((value, i) => Math.abs(value - [7, 32, 80][i]) < 12), label + ' paper ' + rgb);
  const tools = await page.locator('.dialstudio-view-tools > *').evaluateAll(nodes =>
    nodes.map(node => node.getBoundingClientRect().toJSON()));
  const frame = await locator.evaluate(el => el.tagName === 'IFRAME');
  const depth = Math.ceil(2 * dpr);
  const peaks = sides.map((edge, i) => {
    const vertical = i < 2;
    const start = vertical ? sides[2] : sides[0];
    const end = vertical ? sides[3] : sides[1];
    let peak = 0, red = 0;
    for (let u = edge - depth; u < edge + depth; u++) {
      for (let v = start; v < end; v++) {
        const px = vertical ? u : v, py = vertical ? v : u;
        if (px < 0 || px >= width || py < 0 || py >= height) continue;
        // The Back button and Seed preview badge can overlap the left edge.
        if (tools.some(t => px >= t.left * dpr && px < t.right * dpr && py >= t.top * dpr && py < t.bottom * dpr)) continue;
        const offset = 4 * (py * width + px);
        red = Math.max(red, data[offset]);
        peak = Math.max(peak, data[offset], data[offset + 1], data[offset + 2]);
      }
    }
    // Brightest channel of the print is blue (80). The smaller red component
    // catches even a faint grey seam. Covers have their own lighter keyline.
    if (frame && red > 45) errors.push({ label, dpr, box, edge: i, red });
    return peak;
  });
  console.log(label, dpr, box, peaks);
  if (peaks.some(value => value > 110)) errors.push({ label, dpr, box, peaks });
}

async function boardEdges(page, address, works, dpr) {
  await page.goto(address);
  const board = page.getByRole('region', { name: 'Multiview' });
  const cover = id => board.locator(`[data-work="${id}"] .dialstudio-multiview-cover`);
  await page.mouse.move(4, 4);
  for (const { id } of works) {
    await cover(id).locator('img[src]:not([hidden])').waitFor();
    await edges(page, cover(id), dpr, id + ' Multiview', backgrounds[id]);
  }
  const before = await cover('portrait').boundingBox();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 17);
  await page.keyboard.up('Control');
  await until(async () => (await cover('portrait').boundingBox()).width < before.width, 'wheel zoom');
  for (const { id } of works) await edges(page, cover(id), dpr, id + ' zoomed', backgrounds[id]);
}

async function check(page, address, works, dpr) {
  await boardEdges(page, address, works, dpr);
  const stage = page.locator('iframe.dialstudio-stage');
  const peek = page.locator('iframe[data-dialstudio-peek]');
  for (const { id, aspect } of works) {
    await page.setViewportSize({ width: 1279, height: 813 });
    await page.goto(address + '?work=' + id);
    const strip = page.getByRole('listbox');
    const image = await seedCover(strip, 8);
    const paper = backgrounds[id];
    await edges(page, image, dpr, id + ' Seed Cover', paper);
    const sizes = [[1279, 813], [415, 869]];
    if (!paper) sizes.push([1320, 901], [1280, 900]);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await edges(page, stage, dpr, id + ' stage', paper);
      const box = await stage.boundingBox();
      const frame = await page.locator('.dialstudio-stage-frame').boundingBox();
      if (aspect) {
        const [a, b] = aspect.split(':').map(Number);
        assert.ok(Math.abs(box.width - Math.min(frame.width, frame.height * a / b)) <= .5);
        assert.ok(Math.abs(box.height - Math.min(frame.height, frame.width * b / a)) <= .5);
        assert.ok(Math.abs(2 * box.x + box.width - frame.width) <= 1);
        assert.ok(Math.abs(2 * box.y + box.height - frame.height) <= 1);
        const viewport = await stage.evaluate(el => [el.contentWindow.innerWidth, el.contentWindow.innerHeight]);
        // CDP reports fractional-scale bounds as floats, e.g. 535.000015.
        assert.deepEqual(viewport, [+box.width.toFixed(3), +box.height.toFixed(3)]);
        assert.deepEqual(viewport, await stage.evaluate(el => [el.clientWidth, el.clientHeight]));
        if (!Number.isInteger(dpr)) {
          for (const origin of [box.x, box.y]) assert.ok(Math.abs(origin * dpr - Math.round(origin * dpr)) < .001);
        }
      } else assert.deepEqual(box, frame);
      await strip.locator('[data-seed="8"]').hover();
      await peek.waitFor();
      assert.equal(await peek.contentFrame().locator('output').textContent(), '8/62/0/32');
      assert.deepEqual(await peek.boundingBox(), box);
      await edges(page, peek, dpr, id + ' preview', paper);
      await page.mouse.move(300, 200);
      await peek.waitFor({ state: 'detached' });
    }
  }
}

let browser, host;
try {
  const works = studio();
  host = await startDevProxy({ root: project, serve: project });
  for (const dpr of [2, 1, 1.25, 1.5]) {
    // Match Chrome's native raster scale to the requested DPR. Resampling a
    // 1x browser can add a white column even to the print opened directly.
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--force-device-scale-factor=' + dpr] });
    const page = await browser.newPage({ viewport: { width: 1279, height: 813 }, deviceScaleFactor: dpr });
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error.message));
    await check(page, host.workbench, works, dpr);
    await browser.close();
    browser = undefined;
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await host?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
