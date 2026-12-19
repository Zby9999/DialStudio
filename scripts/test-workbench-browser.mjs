// Run after npm run build. The workbench (docs/adr/0004): a Vite + React page
// (scripts/fixtures/workbench) on a real dev server with mallestudio/vite, opened at /__dialstudio and
// driven headlessly. The page runs in the stage, a same-origin iframe; the sidebar sits beside it and
// never covers it. Checks that the stage is the page's real viewport (viewport units, position: fixed,
// a width breakpoint) with the sidebar in and out, that the sidebar drives the page's one store with no
// lag and keeps values in dialstudio/ as before, that the workbench shortcut works whichever document
// has focus, and that the sidebar follows a full reload of the stage.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));

// A scratch copy of the fixture inside the repo, so react and vite resolve from its node_modules.
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'workbench-'));
fs.cpSync(path.join(root, 'scripts/fixtures/workbench'), project, { recursive: true });
const file = path.join(project, 'dialstudio/works/default/hero.json');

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
      { find: /^mallestudio\/styles\.css$/, replacement: dist('styles.css') },
      { find: /^mallestudio\/store$/, replacement: dist('store/index.js') },
      { find: /^mallestudio$/, replacement: dist('index.js') },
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
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const WIDTH = 1280;
const HEIGHT = 900;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  const response = await page.goto(`${origin}/__dialstudio`);
  assert.equal(response.status(), 200, 'the dev server serves the workbench');
  const stageElement = page.locator('iframe[data-dialstudio-stage]');
  await stageElement.waitFor();
  const stage = page.frameLocator('iframe[data-dialstudio-stage]');
  const frame = () => page.frames().find((f) => f !== page.mainFrame());
  await stage.locator('#size').waitFor();
  const sidebar = page.locator('[data-dialstudio-sidebar]');
  const slider = sidebar.getByRole('slider', { name: 'Size', exact: true });
  await slider.waitFor();
  // The workbench's own text is English (#87); the labels in the sidebar are data and keep their language.
  assert.equal(await stageElement.getAttribute('title'), 'Stage');
  assert.equal(await sidebar.getAttribute('aria-label'), 'Sidebar');

  // The Appearance Subject (#50) is the showcase's own: a user's project gets neither it nor its stylesheet.
  assert.equal(await page.locator('[data-subject="appearance"]').count(), 0, 'no Appearance Subject in a user project');
  assert.equal(await sidebar.getByText('Appearance', { exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => document.getElementById('dialstudio-showcase-appearance')), null, 'no appearance stylesheet on the host page');
  assert.equal(await page.evaluate(() => document.documentElement.className), 'dialstudio-host');
  assert.equal(await sidebar.evaluate((el) => (el.getBoundingClientRect().width - ((rail) => rail ? rail.getBoundingClientRect().width + (parseFloat(getComputedStyle(rail.parentElement).columnGap) || 0) : 0)(el.querySelector('.dialstudio-subjects')))), 300, 'the sidebar, less the initials rail, is as wide as theme.css says');

  const box = (locator) => locator.boundingBox();
  // What the page inside the stage sees.
  const inside = () => frame().evaluate(() => {
    const rect = (id) => document.getElementById(id).getBoundingClientRect();
    return {
      innerWidth,
      innerHeight,
      vw: rect('vw').width,
      vh: rect('vw').height,
      fixedRight: rect('fixed').right,
      fixedTop: rect('fixed').top,
      breakpoint: getComputedStyle(document.getElementById('bp'), '::after').content.replace(/"/g, ''),
    };
  });
  // The stage is the page's real viewport, and the page lays itself out by it.
  async function assertStageIsViewport(expectedWidth, label) {
    const rect = await box(stageElement);
    const seen = await inside();
    assert.equal(Math.round(rect.width), expectedWidth, `${label}: the stage is ${expectedWidth} px wide`);
    assert.equal(Math.round(rect.height), HEIGHT, `${label}: the stage is the full window height`);
    assert.equal(seen.innerWidth, Math.round(rect.width), `${label}: the page's viewport width is the stage's`);
    assert.equal(seen.innerHeight, Math.round(rect.height), `${label}: the page's viewport height is the stage's`);
    assert.equal(seen.vw, seen.innerWidth / 2, `${label}: 50vw is half the stage`);
    assert.equal(seen.vh, seen.innerHeight / 4, `${label}: 25vh is a quarter of the stage`);
    assert.equal(seen.fixedRight, seen.innerWidth, `${label}: a fixed element pins to the stage's right edge`);
    assert.equal(seen.fixedTop, 0, `${label}: a fixed element pins to the stage's top edge`);
    assert.equal(seen.breakpoint, expectedWidth <= 1000 ? 'narrow' : 'wide', `${label}: the width breakpoint follows the stage`);
  }

  // 1. The sidebar sits beside the stage and covers none of it.
  const side = await box(sidebar);
  const stageRect = await box(stageElement);
  assert.ok(side.width >= 240 && side.width <= 400, `the sidebar has a panel's width (${side.width})`);
  assert.equal(Math.round(stageRect.x), 0, 'the stage starts at the window\'s left edge');
  assert.equal(Math.round(stageRect.x + stageRect.width), Math.round(side.x), 'the stage ends where the sidebar begins');
  assert.equal(Math.round(side.x + side.width), WIDTH, 'the sidebar ends at the window\'s right edge');
  const sidebarWidth = Math.round(side.width);
  // 2. With the sidebar in, the page lays itself out by the stage.
  await assertStageIsViewport(WIDTH - sidebarWidth, 'sidebar in');
  // The page's own floating panel stays out of the stage; its controls are in the sidebar.
  assert.equal(await stage.locator('.dialkit-root').count(), 0, 'no floating panel inside the stage');

  // 4. Dragging in the sidebar changes the page, in the same frame.
  const before = Number(await stage.locator('#size').innerText());
  assert.equal(before, 40);
  const track = await box(slider);
  const y = track.y + track.height / 2;
  await page.mouse.move(track.x + track.width * 0.4, y);
  await page.mouse.down();
  const lags = [];
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(track.x + track.width * (0.4 + (0.35 * i) / 20), y);
    const value = Number(await slider.getAttribute('aria-valuenow'));
    // What the page shows by its next frame.
    const shown = await frame().evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve({
      size: Number(document.getElementById('size').textContent),
      box: document.getElementById('box').getBoundingClientRect().width,
    }))));
    if (shown.size !== value || shown.box !== value * 4) lags.push({ value, ...shown });
  }
  await page.mouse.up();
  assert.deepEqual(lags, [], 'every step of the drag reached the page by its next frame');
  const dragged = Number(await stage.locator('#size').innerText());
  assert.ok(dragged > 60, `the drag moved the value (now ${dragged})`);
  // Current values are still kept in the project (Ticket #5), and only there.
  await until(() => JSON.parse(fs.readFileSync(file, 'utf8')).values.size === dragged, `the file holds the dragged value ${dragged}`);

  // The sidebar and the page share one store: a change made in the page shows in the sidebar.
  await frame().evaluate(() => globalThis[Symbol.for('dialkit.v2.DialStore')].updateValue('hero', 'size', 23));
  await until(async () => Number(await slider.getAttribute('aria-valuenow')) === 23, 'the sidebar follows a change made in the page');
  assert.equal(await stage.locator('#size').innerText(), '23');

  // 3. Collapsing the sidebar gives the stage the whole window; expanding brings it back.
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await until(async () => Math.round((await box(stageElement)).width) === WIDTH, 'the stage fills the window once the sidebar is collapsed');
  assert.equal(await sidebar.isVisible(), false, 'the collapsed sidebar is gone');
  await assertStageIsViewport(WIDTH, 'sidebar collapsed');
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await until(async () => Math.round((await box(stageElement)).width) === WIDTH - sidebarWidth, 'expanding brings the sidebar back');
  await assertStageIsViewport(WIDTH - sidebarWidth, 'sidebar expanded again');
  assert.equal(await sidebar.getByRole('slider', { name: 'Size', exact: true }).getAttribute('aria-valuenow'), '23', 'the sidebar comes back as it was');

  // 5. The workbench shortcut (Mod+\ toggles the sidebar) works with focus in the stage...
  const stageWidth = async () => Math.round((await box(stageElement)).width);
  await stage.locator('#vw').click();
  assert.equal(await frame().evaluate(() => document.hasFocus()), true, 'focus is in the stage');
  await page.keyboard.press('ControlOrMeta+Backslash');
  await until(async () => (await stageWidth()) === WIDTH, 'the shortcut collapses the sidebar with focus in the stage');
  await page.keyboard.press('ControlOrMeta+Backslash');
  await until(async () => (await stageWidth()) === WIDTH - sidebarWidth, 'the shortcut expands the sidebar with focus in the stage');
  // ...and with focus in the sidebar.
  await sidebar.getByRole('slider', { name: 'Size', exact: true }).focus();
  assert.equal(await frame().evaluate(() => document.hasFocus()), false, 'focus is in the sidebar');
  await page.keyboard.press('ControlOrMeta+Backslash');
  await until(async () => (await stageWidth()) === WIDTH, 'the shortcut collapses the sidebar with focus in the sidebar');
  await page.keyboard.press('ControlOrMeta+Backslash');
  await until(async () => (await stageWidth()) === WIDTH - sidebarWidth, 'the shortcut expands the sidebar with focus in the sidebar');
  // The page's own shortcuts never heard the workbench's, neither its keydown nor its keyup.
  assert.deepEqual((await frame().evaluate(() => window.__keys)).filter((k) => k.key === '\\'), [], 'the workbench shortcut is not passed to the page');

  // A control's own shortcut (hold S and scroll adjusts Size) works with focus in the stage too.
  await stage.locator('#vw').click();
  const held = Number(await stage.locator('#size').innerText());
  const stageBox = await box(stageElement);
  await page.mouse.move(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height / 2);
  await page.keyboard.down('s');
  await page.mouse.wheel(0, -100);
  await until(async () => Number(await stage.locator('#size').innerText()) === held + 1, 'hold S and scroll over the stage adjusts Size');
  await page.keyboard.up('s');
  await page.mouse.wheel(0, -100);
  await page.waitForTimeout(100);
  assert.equal(Number(await stage.locator('#size').innerText()), held + 1, 'without S held, scrolling leaves Size alone');
  // And with focus in the sidebar.
  await sidebar.getByRole('slider', { name: 'Size', exact: true }).focus();
  await page.mouse.move(side.x + side.width / 2, side.y + side.height - 20);
  await page.keyboard.down('s');
  await page.mouse.wheel(0, -100);
  await until(async () => Number(await stage.locator('#size').innerText()) === held + 2, 'hold S and scroll with focus in the sidebar adjusts Size');
  await page.keyboard.up('s');
  await frame().evaluate((value) => globalThis[Symbol.for('dialkit.v2.DialStore')].updateValue('hero', 'size', value), 23);

  // Keys the sidebar has no use for go on to the page (untrusted, per ADR 0004); a focused control keeps its own.
  await frame().evaluate(() => { window.__keys = []; });
  await sidebar.getByRole('slider', { name: 'Size', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await sidebar.getByRole('slider', { name: 'Size', exact: true }).getAttribute('aria-valuenow'), '24', 'the focused slider takes the arrow key');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('k');
  await until(async () => (await frame().evaluate(() => window.__keys)).some((k) => k.key === 'k' && k.type === 'keyup'), 'a key pressed with nothing in the sidebar focused reaches the page');
  assert.deepEqual(await frame().evaluate(() => window.__keys), [{ type: 'keydown', key: 'k', trusted: false }, { type: 'keyup', key: 'k', trusted: false }], 'only the unclaimed key reached the page, marked untrusted');

  // A full reload of the stage gives the page a new store; the sidebar follows it.
  const load = await frame().evaluate(() => window.__load);
  await frame().evaluate(() => location.reload());
  await until(async () => (await frame().evaluate(() => window.__load)) !== load, 'the stage reloaded');
  await stage.locator('#size').waitFor();
  await until(async () => (await stage.locator('#size').innerText()) === '24', 'the reloaded page reads the kept value');
  const again = sidebar.getByRole('slider', { name: 'Size', exact: true });
  await again.waitFor();
  await again.focus();
  await page.keyboard.press('ArrowRight');
  await until(async () => (await stage.locator('#size').innerText()) === '25', 'after a reload the sidebar drives the new page');
  await frame().evaluate(() => globalThis[Symbol.for('dialkit.v2.DialStore')].updateValue('hero', 'size', 31));
  await until(async () => (await again.getAttribute('aria-valuenow')) === '31', 'after a reload the sidebar follows the new page');
  await until(() => JSON.parse(fs.readFileSync(file, 'utf8')).values.size === 31, 'values are kept after a reload too');
  assert.equal(await stage.locator('.dialkit-root').count(), 0, 'no floating panel inside the reloaded stage');

  // Opened by itself, outside the workbench, the page still has its floating panel.
  const plain = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
  plain.on('pageerror', (error) => errors.push(error.message));
  await plain.goto(`${origin}/`);
  await plain.getByRole('slider', { name: 'Size', exact: true }).waitFor();
  assert.equal(await plain.locator('#size').innerText(), '31');
  await plain.close();

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Workbench: stage as viewport, sidebar beside it, collapse, drag without lag, shared store, workbench and control shortcuts in both documents and stage reload passed');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
