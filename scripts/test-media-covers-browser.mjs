// #147. Inspect the actual displayed JPEG at both edges of a delayed portrait.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startDevProxy } from '../dist/host/index.js';
import { seedCover } from './lib/studio-workbench.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const { PNG } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle');
const scratch = path.resolve(import.meta.dirname, '../.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'media-covers-'));

async function checkPicture(image, samples) {
  const { width, height, data } = PNG.sync.read(await image.screenshot());
  for (const [label, x, y, expected] of samples) {
    const i = 4 * (Math.floor(y * height) * width + Math.floor(x * width));
    const rgb = [...data.subarray(i, i + 3)];
    console.log(label, width, height, rgb);
    assert.ok(rgb.every((v, j) => Math.abs(v - expected[j]) < 10), label + ' expected ' + expected);
  }
}

// Hold a real font transfer past the drawing deadline, then let Chrome load
// the same bytes. A queued Seed must still be able to draw without a reload.
async function checkSlowFont(page, address, app) {
  const core = path.dirname(createRequire(import.meta.url).resolve('playwright-core/package.json'));
  const font = fs.readdirSync(core, { recursive: true }).find(file => file.endsWith('.ttf'));
  fs.copyFileSync(path.join(core, font), path.join(project, 'delayed.ttf'));
  fs.appendFileSync(app, `
    if (window.frameElement?.hasAttribute('data-dialstudio-preview')) {
      window.addEventListener('load', () => {
        const face = new FontFace('Delayed', 'url(/delayed.ttf)');
        document.fonts.add(face);
        face.load();
      });
    }
  `);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/delayed.ttf', async route => {
    await gate;
    await route.continue();
  });
  try {
    await page.goto(address + '?work=print');
    const strip = page.getByRole('listbox');
    await strip.waitFor();
    const replica = page.frameLocator('iframe[data-dialstudio-preview]');
    await replica.locator('html[data-dialstudio-aspect]').waitFor({ state: 'attached' });
    assert.equal(await replica.locator('body').evaluate(body => body.ownerDocument.fonts.status), 'loading');
    await page.waitForEvent('console', {
      predicate: msg => msg.type() === 'warning' && msg.text().includes('The artwork did not finish drawing'),
      timeout: 18000,
    });
    assert.equal(await strip.locator('img[src]').count(), 0);
    release();
    const next = await seedCover(strip, 8);
    await checkPicture(next, [['Seed after font recovery', 0.5, 0.87, [240, 96, 128]]]);
    assert.equal(await replica.locator('body').evaluate(body => body.ownerDocument.fonts.status), 'loaded');
  } finally {
    release();
  }
}

let browser, host;
try {
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/vanilla-host'), project, { recursive: true });
  const vendor = path.join(project, 'vendor/mallestudio');
  fs.mkdirSync(vendor, { recursive: true });
  for (const file of ['browser.global.js', 'styles.css']) fs.copyFileSync(path.resolve(import.meta.dirname, '../dist/vanilla', file), path.join(vendor, file));
  fs.mkdirSync(path.join(project, 'dialstudio'), { recursive: true });
  const works = [
    { id: 'print', title: 'Print', url: '/' },
    { id: 'gl', title: 'Glass', url: '/glass.html', aspect: '16:9' },
  ];
  fs.writeFileSync(path.join(project, 'glass.html'), `<!doctype html>
    <html><head><style>body { margin: 0 } canvas { display: block; width: 100vw; height: 100vh }</style></head>
    <body><canvas width="320" height="180"></canvas><script>
      const gl = document.querySelector('canvas').getContext('webgl2');
      gl.clearColor(0.85, 0.25, 0.5, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(160, 0, 160, 180);
      gl.clearColor(0.2, 0.75, 0.8, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    </script></body></html>`);
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({ works }));
  fs.writeFileSync(path.join(project, 'print.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <circle cx="50" cy="50" r="35" fill="#ff8040"/></svg>`);
  const app = path.join(project, 'app.js');
  fs.writeFileSync(app, fs.readFileSync(app, 'utf8').replace('size: [40', "pattern: { type: 'seed', default: 7 }, size: [40"));
  fs.appendFileSync(app, `
    document.documentElement.setAttribute('data-dialstudio-loading', '');
    window.addEventListener('load', () => setTimeout(async () => {
      const ink = await (await fetch('/print.svg')).text();
      document.documentElement.setAttribute('data-dialstudio-aspect', '3:4');
      const poster = document.createElement('section');
      poster.style.cssText = 'position:fixed;inset:0;background:#204080';
      poster.innerHTML = ink + '<canvas width="300" height="100" style="display:block;width:100%"></canvas>';
      document.body.append(poster);
      const ctx = poster.querySelector('canvas').getContext('2d');
      hero.subscribe(({ pattern }) => {
        ctx.fillStyle = pattern % 2 ? '#20d080' : '#f06080';
        ctx.fillRect(0, 0, 300, 100);
      }, true);
      document.documentElement.removeAttribute('data-dialstudio-loading');
    }, 450));
  `);
  host = await startDevProxy({ root: project, serve: project });
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(host.workbench);
  const print = page.getByRole('button', { name: 'Print' }).locator('img');
  await checkPicture(print, [
    ['DOM', 0.05, 0.05, [32, 64, 128]],
    ['SVG', 0.5, 0.38, [255, 128, 64]],
    ['Canvas', 0.95, 0.95, [32, 208, 128]],
  ]);
  assert.deepEqual(await print.evaluate(img => [img.naturalWidth, img.naturalHeight]), [576, 768]);
  const glass = page.getByRole('button', { name: 'Glass' });
  const halves = [['WebGL left', 0.1, 0.5, [217, 64, 128]], ['WebGL right', 0.9, 0.5, [51, 191, 204]]];
  await checkPicture(glass.locator('img'), halves);
  await glass.click();
  const live = page.frameLocator('iframe.dialstudio-stage').locator('canvas');
  await checkPicture(live, halves);
  assert.equal(await live.evaluate(canvas => canvas.getContext('webgl2').getContextAttributes().preserveDrawingBuffer), false);
  await page.getByRole('button', { name: 'Back to Multiview' }).click();
  await print.click();
  const strip = page.getByRole('listbox');
  for (const [seed, color] of [[7, [32, 208, 128]], [8, [240, 96, 128]]]) {
    const image = await seedCover(strip, seed);
    await checkPicture(image, [['Seed ' + seed, 0.5, 0.87, color]]);
  }
  // Enter a different Work during a fresh, delayed draw. The cancelled page
  // must never start its illustration request or publish an early picture.
  // Returning to Multiview validates the previous Cover asynchronously.
  // Finish that HEAD before counting requests from the new document.
  const validation = page.waitForResponse(response =>
    response.request().method() === 'HEAD' && new URL(response.url()).pathname === '/print.svg');
  await page.keyboard.press('Escape');
  await glass.waitFor();
  assert.ok((await validation).ok());
  const requests = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/print.svg') requests.push(request.method());
  });
  // Invalidate the old portrait so the interrupted drawing really starts again.
  fs.appendFileSync(app, '\n// New edition of the portrait.\n');
  await page.reload({ waitUntil: 'domcontentloaded' });
  const pending = page.frameLocator('iframe[data-dialstudio-work="print"]').locator('html[data-dialstudio-loading]');
  await pending.waitFor({ state: 'attached' });
  await glass.click();
  await live.waitFor();
  await page.waitForTimeout(600);
  assert.deepEqual(requests, []);
  assert.equal(await page.locator('iframe[data-dialstudio-preview]').count(), 0);
  assert.equal(await page.locator('[data-work="print"] img').getAttribute('src'), null);
  // Replace the script after Chrome starts the delayed drawing. Reject
  // the old pixels even when its Subject revision is still the same.
  await page.goto(host.workbench, { waitUntil: 'domcontentloaded' });
  await pending.waitFor({ state: 'attached' });
  fs.writeFileSync(app, fs.readFileSync(app, 'utf8').replace('#204080', '#803020'));
  await checkPicture(print, [['new edition', 0.05, 0.05, [128, 48, 32]]]);
  assert.deepEqual(requests, ['GET', 'HEAD', 'GET', 'HEAD'], 'check both drawings and publish only the current script');
  await page.reload();
  await checkPicture(print, [['reused new edition', 0.05, 0.05, [128, 48, 32]]]);
  assert.deepEqual(requests, ['GET', 'HEAD', 'GET', 'HEAD', 'HEAD'], 'the completed drawing is reused');
  await checkSlowFont(page, host.workbench, app);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await host?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
