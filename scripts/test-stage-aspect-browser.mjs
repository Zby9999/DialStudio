// Run after npm run build. A fixed aspect for the stage (Ticket #18): a page declares one (React `useStageAspect`,
// vanilla `setStageAspect`, or `data-dialstudio-aspect` on its root element) and the workbench sizes the stage to
// it, centred in the stage area with the surround colour around it. Vite pages (scripts/fixtures/stage-aspect) opened at
// /__dialstudio and driven headlessly.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'stage-aspect-'));
fs.cpSync(path.join(root, 'scripts/fixtures/stage-aspect'), project, { recursive: true });

const dist = (entry) => path.join(root, 'dist', entry);
const server = await createServer({
  root: project,
  configFile: false,
  logLevel: 'warn',
  clearScreen: false,
  server: { host: '127.0.0.1', port: 0, strictPort: false },
  plugins: [dialkit()],
  resolve: {
    alias: [
      { find: /^dialstudio\/styles\.css$/, replacement: dist('styles.css') },
      { find: /^dialstudio\/vanilla$/, replacement: dist('vanilla/index.js') },
      { find: /^dialstudio\/store$/, replacement: dist('store/index.js') },
      { find: /^dialstudio$/, replacement: dist('index.js') },
    ],
  },
});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');

async function until(check, message, timeout = 5000) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      if (await check()) return;
    } catch {}
    if (Date.now() > end) assert.fail(message);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a} is not ${b} (±${tolerance})`);

const WIDTH = 1280;
const HEIGHT = 900;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
async function open(url, options = {}) {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, ...options });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(url);
  return page;
}

/** The workbench with `pagePath` in its stage, once the page has drawn. */
async function workbench(pagePath, options) {
  const page = await open(`${origin}/__dialstudio${pagePath ? `?page=${encodeURIComponent(pagePath)}` : ''}`, options);
  const frame = () => page.frames().find((f) => f !== page.mainFrame());
  await until(async () => !!(await frame()?.evaluate(() => document.readyState === 'complete')), 'the page is in the stage');
  return { page, frame };
}

/** Where the stage may go: the stage area above the play bar, if the page has one. */
async function available(page) {
  const area = await page.locator('.dialstudio-stage-area').boundingBox();
  const bar = page.locator('.dialstudio-stage-area > [data-dialstudio-playbar]');
  if (!(await bar.isVisible())) return area;
  const barBox = await bar.boundingBox();
  return { ...area, height: barBox.y - area.y };
}

/** The stage has `ratio` (width / height), as large as fits in the available area and centred in it; the page sees it as its viewport. */
async function assertFitted({ page, frame }, ratio, label) {
  const area = await available(page);
  const stage = await page.locator('iframe[data-dialstudio-stage]').boundingBox();
  near(stage.width / stage.height, ratio, 0.01, `${label}: the stage has the declared aspect`);
  const fillsWidth = Math.abs(stage.width - area.width) <= 1;
  const fillsHeight = Math.abs(stage.height - area.height) <= 1;
  assert.ok(fillsWidth || fillsHeight, `${label}: the stage is as large as fits (${stage.width}×${stage.height} in ${area.width}×${area.height})`);
  assert.ok(stage.width <= area.width + 0.5 && stage.height <= area.height + 0.5, `${label}: the stage stays inside the available area`);
  near(stage.x - area.x, area.x + area.width - (stage.x + stage.width), 1, `${label}: as much room left as right`);
  near(stage.y - area.y, area.y + area.height - (stage.y + stage.height), 1, `${label}: as much room above as below`);
  const seen = await frame().evaluate(() => ({ width: innerWidth, height: innerHeight }));
  near(seen.width, stage.width, 1, `${label}: the page's viewport is as wide as the stage`);
  near(seen.height, stage.height, 1, `${label}: the page's viewport is as tall as the stage`);
  return stage;
}

/** No aspect: the stage fills the stage area on the stage's own background, as before Ticket #18. */
async function assertFillsArea({ page, frame }, label) {
  const area = await page.locator('.dialstudio-stage-area').boundingBox();
  const stage = await page.locator('iframe[data-dialstudio-stage]').boundingBox();
  for (const side of ['x', 'y', 'width', 'height']) near(stage[side], area[side], 0.5, `${label}: the stage fills the stage area (${side})`);
  const seen = await frame().evaluate(() => ({ width: innerWidth, height: innerHeight }));
  near(seen.width, stage.width, 1, `${label}: the page's viewport is the stage area's width`);
  near(seen.height, stage.height, 1, `${label}: the page's viewport is the stage area's height`);
  assert.equal(await page.locator('.dialstudio-stage-area').getAttribute('data-aspect'), null, `${label}: no aspect on the stage area`);
  assert.deepEqual(await pixel(page, area.x + 4, area.y + area.height / 2), await hostColor(page, '--dialstudio-stage-bg'), `${label}: the stage's own background, no surround colour`);
}

/** assertFitted once the layout has settled (after a resize, a collapse, a new declaration). */
async function fitted(bench, ratio, label) {
  await until(async () => { await assertFitted(bench, ratio, label); return true; }, `${label}: the stage settles at the declared aspect`, 3000).catch(() => {});
  return assertFitted(bench, ratio, label);
}

/** The colour painted at (x, y) in the host page, as [r, g, b]. */
async function pixel(page, x, y) {
  const png = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png.toString('base64'));
}

/** A host page variable (theme.css) resolved to the [r, g, b] it paints. */
async function hostColor(page, variable) {
  return page.evaluate((name) => {
    const probe = document.body.appendChild(document.createElement('div'));
    probe.style.background = `var(${name})`;
    const [r, g, b] = getComputedStyle(probe).backgroundColor.match(/\d+(\.\d+)?/g).map(Number);
    probe.remove();
    return [r, g, b];
  }, variable);
}

try {
  // ---- 1. A page that declares 3:4 (React): the stage is 3:4, as large as fits and centred ----
  {
    const bench = await workbench('');
    await until(async () => {
      const stage = await bench.page.locator('iframe[data-dialstudio-stage]').boundingBox();
      return Math.abs(stage.width / stage.height - 3 / 4) < 0.01;
    }, 'the stage takes the declared 3:4');
    const stage = await assertFitted(bench, 3 / 4, '3:4, sidebar in');
    near(stage.height, HEIGHT, 1, '3:4 in a wide area: the stage is as tall as the window');
    await bench.page.close();
    console.log('  ✓ a declared 3:4 sizes the stage to 3:4, as large as fits and centred');
  }

  // ---- 2. The surround colour around the stage; the aspect holds as the window, the sidebar and the play bar change the room ----
  {
    const bench = await workbench('', { colorScheme: 'dark' });
    const { page, frame } = bench;
    let stage = await fitted(bench, 3 / 4, 'dark');
    let area = await available(page);
    const surround = await hostColor(page, '--dialstudio-surround');
    assert.deepEqual(surround, [17, 17, 17], 'dark: the surround colour is dark grey');
    const middle = area.y + area.height / 2;
    assert.deepEqual(await pixel(page, area.x + (stage.x - area.x) / 2, middle), surround, 'the surround colour left of the stage');
    assert.deepEqual(await pixel(page, (stage.x + stage.width + area.x + area.width) / 2, middle), surround, 'the surround colour right of the stage');

    // A narrower window: 3:4 is now limited by the width.
    await page.setViewportSize({ width: 700, height: HEIGHT });
    stage = await fitted(bench, 3 / 4, 'narrow window');
    area = await available(page);
    near(stage.width, area.width, 1, 'narrow window: the stage is as wide as the stage area');
    assert.deepEqual(await pixel(page, area.x + area.width / 2, area.y + (stage.y - area.y) / 2), surround, 'the surround colour above the stage');
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await fitted(bench, 3 / 4, 'window back to its size');

    // The sidebar collapsed and back.
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await until(async () => Math.round((await page.locator('.dialstudio-stage-area').boundingBox()).width) === WIDTH, 'the stage area takes the window');
    await fitted(bench, 3 / 4, 'sidebar collapsed');
    await page.getByRole('button', { name: 'Expand sidebar' }).click();
    await fitted(bench, 3 / 4, 'sidebar expanded');

    // A wider sidebar (the 侧栏宽度 variable, #50), with the window narrow enough that the width limits the stage.
    await page.setViewportSize({ width: 900, height: HEIGHT });
    const before = await fitted(bench, 3 / 4, 'before a wider sidebar');
    await page.evaluate(() => document.documentElement.style.setProperty('--dialstudio-sidebar-width', '420px'));
    await until(async () => (await page.locator('[data-dialstudio-sidebar]').boundingBox()).width === 420, 'the sidebar is wider');
    stage = await fitted(bench, 3 / 4, 'wider sidebar');
    assert.ok(stage.width < before.width - 50, `a wider sidebar leaves a smaller stage (${stage.width} < ${before.width})`);
    await page.evaluate(() => document.documentElement.style.removeProperty('--dialstudio-sidebar-width'));
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });

    // The play bar appears below the stage: the stage keeps its aspect in the shorter room above it.
    await frame().evaluate(() => window.__setClock(true));
    await page.locator('.dialstudio-stage-area > [data-dialstudio-playbar]').waitFor();
    stage = await fitted(bench, 3 / 4, 'with a play bar');
    const bar = await page.locator('.dialstudio-stage-area > [data-dialstudio-playbar]').boundingBox();
    assert.ok(stage.y + stage.height <= bar.y + 0.5, 'the play bar covers none of the stage');
    near(stage.height, bar.y - (await page.locator('.dialstudio-stage-area').boundingBox()).y, 1, 'with a play bar: the stage is as tall as the room above it');

    // Light: the surround colour is the light theme's (theme.css), the same variable.
    await page.emulateMedia({ colorScheme: 'light' });
    const light = await hostColor(page, '--dialstudio-surround');
    assert.notDeepEqual(light, surround, 'the light theme has its own surround colour');
    stage = await fitted(bench, 3 / 4, 'light');
    area = await available(page);
    assert.deepEqual(await pixel(page, area.x + (stage.x - area.x) / 2, area.y + area.height / 2), light, 'light: the surround colour beside the stage');
    await page.close();
    console.log('  ✓ the surround colour around it; the aspect holds through window, sidebar and play bar changes');
  }

  // ---- 3. A page that declares no aspect: the stage fills the stage area, as before ----
  {
    const bench = await workbench('/plain.html', { colorScheme: 'dark' });
    const { page, frame } = bench;
    await frame().locator('#size').waitFor();
    const assertFills = (label) => assertFillsArea(bench, label);
    await assertFills('no aspect');
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await until(async () => Math.round((await page.locator('iframe[data-dialstudio-stage]').boundingBox()).width) === WIDTH, 'the stage takes the window');
    await assertFills('no aspect, sidebar collapsed');
    await page.getByRole('button', { name: 'Expand sidebar' }).click();

    // To a page with an aspect and back, in the same stage.
    await frame().evaluate(() => { location.href = '/'; });
    await until(async () => (await frame().evaluate(() => location.pathname)) === '/' && (await frame().evaluate(() => typeof window.__setAspect === 'function')), 'the stage went to the poster');
    await fitted(bench, 3 / 4, 'after going to a page with an aspect');
    await frame().evaluate(() => { location.href = '/plain.html'; });
    await until(async () => (await frame().evaluate(() => location.pathname)) === '/plain.html', 'the stage went back');
    await frame().locator('#size').waitFor();
    await until(async () => (await page.locator('.dialstudio-stage-area').getAttribute('data-aspect')) === null, 'the aspect leaves with the page');
    await assertFills('back on a page without an aspect');

    // A declaration changed and taken back while the page runs.
    await frame().evaluate(() => { location.href = '/'; });
    await until(async () => (await frame().evaluate(() => typeof window.__setAspect === 'function')), 'the stage went to the poster again');
    await fitted(bench, 3 / 4, 'poster again');
    await frame().evaluate(() => window.__setAspect('16:9'));
    await fitted(bench, 16 / 9, 'changed to 16:9 while running');
    await frame().evaluate(() => window.__setAspect(null));
    await until(async () => (await page.locator('.dialstudio-stage-area').getAttribute('data-aspect')) === null, 'a declaration taken back leaves the stage');
    await assertFills('declaration taken back');
    await page.close();

    // Opened directly, a page with an aspect fills its window as it always did.
    const direct = await open(`${origin}/`);
    await direct.locator('#size').waitFor();
    assert.equal(await direct.evaluate(() => document.documentElement.getAttribute('data-dialstudio-aspect')), '3:4', 'the page declares 3:4');
    assert.deepEqual(await direct.evaluate(() => ({ width: innerWidth, height: innerHeight })), { width: WIDTH, height: HEIGHT }, 'opened directly, the page has the whole window');
    await direct.close();
    console.log('  ✓ without an aspect the stage fills the stage area, as before; opened directly a page fills its window');
  }

  // ---- 4. Vanilla, the HTML alone, a declaration that is not an aspect, and a reload ----
  {
    // Vanilla: 16:9 is limited by the width of the stage area.
    const bench = await workbench('/vanilla.html');
    const { page, frame } = bench;
    await until(async () => (await frame().evaluate(() => document.getElementById('size').textContent)) === '40', 'the vanilla page ran');
    const wide = await fitted(bench, 16 / 9, 'vanilla 16:9');
    near(wide.width, (await available(page)).width, 1, '16:9 in a tall area: the stage is as wide as the stage area');
    await frame().evaluate(() => window.__aspect.destroy());
    await until(async () => (await page.locator('.dialstudio-stage-area').getAttribute('data-aspect')) === null, 'destroy() takes the declaration back');
    await assertFillsArea(bench, 'vanilla, declaration destroyed');
    await frame().evaluate(() => { window.__aspect = window.__setStageAspect('1.91:1'); });
    await fitted(bench, 1.91, 'vanilla, declared again with decimals');

    // Only the HTML says it: <html data-dialstudio-aspect="1:1">, no script.
    await frame().evaluate(() => { location.href = '/static.html'; });
    await until(async () => (await frame().evaluate(() => location.pathname)) === '/static.html', 'the stage went to the static page');
    await fitted(bench, 1, 'declared in the HTML');
    // An attribute that is not an aspect: the workbench says so, and the stage fills the stage area.
    const hostMessages = [];
    page.on('console', (message) => hostMessages.push(message.text()));
    await frame().evaluate(() => document.documentElement.setAttribute('data-dialstudio-aspect', 'wide'));
    await until(() => hostMessages.some((text) => text.includes('[dialstudio] the stage aspect is width:height') && text.includes('"wide"')), 'an attribute that is not an aspect warns');
    await assertFillsArea(bench, 'an attribute that is not an aspect');
    await page.close();

    // Not an aspect: a warning in development, and the stage is left as it is.
    const messages = [];
    const odd = await workbench(`/?aspect=${encodeURIComponent('wide')}`);
    odd.page.on('console', (message) => messages.push(message.text()));
    await odd.frame().locator('#size').waitFor();
    await until(async () => (await odd.frame().evaluate(() => typeof window.__setAspect === 'function')), 'the page ran');
    await odd.frame().evaluate(() => window.__setAspect('0:4'));
    await until(() => messages.some((text) => text.includes('[dialstudio] the stage aspect is width:height') && text.includes('"0:4"')), 'a declaration that is not an aspect warns');
    await assertFillsArea(odd, 'not an aspect');
    await odd.page.close();

    // A reload of the stage keeps the aspect in every frame: the page is never drawn at another size in between.
    const again = await workbench('');
    await fitted(again, 3 / 4, 'before a reload');
    const load = await again.frame().evaluate(() => window.__load);
    await again.page.evaluate(() => {
      const stage = document.querySelector('iframe[data-dialstudio-stage]');
      window.__widths = [];
      const sample = () => { window.__widths.push(stage.getBoundingClientRect().width); window.__sampling = requestAnimationFrame(sample); };
      sample();
    });
    await again.frame().evaluate(() => location.reload());
    await until(async () => (await again.frame().evaluate(() => window.__load)) !== load, 'the stage reloaded');
    await again.frame().locator('#size').waitFor();
    await again.page.waitForTimeout(300);
    const widths = await again.page.evaluate(() => { cancelAnimationFrame(window.__sampling); return window.__widths; });
    const poster = (await again.page.locator('iframe[data-dialstudio-stage]').boundingBox()).width;
    assert.deepEqual(widths.filter((width) => Math.abs(width - poster) > 1), [], 'every frame of the reload shows the stage at 3:4');
    await fitted(again, 3 / 4, 'after a reload');
    await again.page.close();
    console.log('  ✓ vanilla setStageAspect, the HTML attribute alone, warnings for what is not an aspect, and a reload that keeps it');
  }

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Stage aspect passed');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
