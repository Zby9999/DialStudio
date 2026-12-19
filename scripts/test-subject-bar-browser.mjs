// Run after npm run build. The initials bar (Ticket #12): in the workbench, a column of buttons on the
// sidebar's left, one per Subject, picks which Subject the sidebar shows. A Vite + React page
// (scripts/fixtures/subject-bar) with three Subjects, two of whose labels share their first letter,
// opened at /__dialstudio and driven headlessly. Checks the initials (an English label's first letter, in
// capitals, Ticket #64) and the conflict rule (more letters until they differ), the full label on hover,
// switching, the choice kept across a reload, Subjects coming and going while the page runs (with a fallback
// when the chosen one leaves), and no bar for a lone Subject.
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
const project = fs.mkdtempSync(path.join(scratch, 'subject-bar-'));
fs.cpSync(path.join(root, 'scripts/fixtures/subject-bar'), project, { recursive: true });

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

const STORAGE_KEY = 'dialstudio.workbench.subject';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto(`${origin}/__dialstudio`);
  const stage = page.frameLocator('iframe[data-dialstudio-stage]');
  const frame = () => page.frames().find((f) => f !== page.mainFrame());
  await stage.locator('#fontSize').waitFor();
  const sidebar = page.locator('[data-dialstudio-sidebar]');
  const bar = sidebar.locator('[data-dialstudio-subjects]');
  const buttons = bar.getByRole('button');
  const button = (key) => bar.locator(`[data-subject="${key}"]`);
  const slider = (name) => sidebar.getByRole('slider', { name, exact: true });
  // What the bar shows: each button's key, text, full label, and whether it is the one chosen.
  const shown = () => buttons.evaluateAll((els) => els.map((el) => ({
    key: el.dataset.subject,
    text: el.querySelector('.dialstudio-subject-initials').textContent,
    label: el.getAttribute('aria-label'),
    pressed: el.getAttribute('aria-pressed'),
  })));
  // Which Subjects' controls the sidebar has.
  const sliders = async () => (await sidebar.getByRole('slider').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))).sort();

  // 1. Three Subjects: a bar of three, in the page's order. "Title" and "Tag" share T, so both show two
  // letters; "particles" keeps one, a capital. Hovering the bar opens every button to its full label. The first is chosen.
  await until(async () => (await buttons.count()) === 3, 'the bar has a button per Subject');
  assert.deepEqual(await shown(), [
    { key: 'title', text: 'Ti', label: 'Title', pressed: 'true' },
    { key: 'tag', text: 'Ta', label: 'Tag', pressed: 'false' },
    { key: 'particles', text: 'P', label: 'particles', pressed: 'false' },
  ]);
  for (const key of ['title', 'tag', 'particles']) {
    assert.equal(await button(key).getAttribute('title'), null, `${key}: no tooltip, the column opens instead`);
  }
  // Hovering the bar opens it to the left, over the stage: the full labels, every button as wide as the longest, the
  // right edges on the bar's. Nothing beside the bar moves.
  const panelX = () => sidebar.locator('.dialstudio-sidebar-panel').evaluate((el) => el.getBoundingClientRect().x);
  const opened = () => buttons.evaluateAll((els) => els.map((el) => {
    const box = el.getBoundingClientRect();
    return { text: el.innerText, width: Math.round(box.width), right: Math.round(box.right) };
  }));
  const barRight = Math.round((await bar.boundingBox()).x + (await bar.boundingBox()).width);
  const panelBefore = await panelX();
  assert.deepEqual((await opened()).map((b) => b.text), ['Ti', 'Ta', 'P'], 'at rest only the initials show');
  await button('particles').hover();
  await until(async () => (await opened())[2].text === 'particles', 'hovering the bar opens it');
  const open = await opened();
  assert.deepEqual(open.map((b) => b.text), ['Title', 'Tag', 'particles'], 'the full labels, in order');
  assert.equal(new Set(open.map((b) => b.width)).size, 1, `every button as wide as the longest (${open.map((b) => b.width)})`);
  assert.ok(open.every((b) => b.right === barRight), 'opened to the left, from the bar\'s right edge');
  assert.equal(await panelX(), panelBefore, 'the panel beside the bar does not move');
  await button('tag').click();
  await until(async () => (await shown())[1].pressed === 'true', 'an opened button chooses its Subject');
  await button('title').click();
  await page.mouse.move(0, 0);
  assert.deepEqual(await sliders(), ['字号'], 'the sidebar shows only the chosen Subject');
  const barBox = await bar.boundingBox();
  const panelBox = await sidebar.locator('.dialkit-panel').boundingBox();
  assert.ok(barBox.x + barBox.width <= panelBox.x + 0.5, 'the bar sits on the left of the Subject\'s controls');

  // 2. Clicking a button switches the Subject; its controls drive the page as before.
  await button('particles').click();
  await until(async () => (await sliders()).join() === '数量', 'clicking P shows the particles Subject');
  assert.deepEqual((await shown()).map((b) => b.pressed), ['false', 'false', 'true']);
  await slider('数量').focus();
  await page.keyboard.press('ArrowRight');
  await until(async () => (await stage.locator('#count').innerText()) === '51', 'the shown Subject\'s controls drive the page');
  await button('tag').click();
  await until(async () => (await sliders()).join() === '间距', 'clicking Ta shows the tag Subject');
  // A Subject collapsed earlier opens with the click that picks it.
  await frame().evaluate(() => globalThis[Symbol.for('dialkit.v2.DialStore')].setPanelOpen('particles', false));
  await button('particles').click();
  await until(async () => (await sliders()).join() === '数量', 'and back to particles, open');

  // 3. The choice is interface state, kept in the browser's storage, so a reload comes back to it.
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY), 'particles');
  await page.reload();
  await stage.locator('#count').waitFor();
  await until(async () => (await buttons.count()) === 3, 'the bar is back after a reload');
  assert.equal(await button('particles').getAttribute('aria-pressed'), 'true', 'the chosen Subject is kept across a reload');
  assert.deepEqual(await sliders(), ['数量']);

  // 4. Subjects come and go while the page runs. When the chosen one leaves, the sidebar falls back to the first;
  // the choice is remembered, so it comes back when its Subject does.
  await frame().evaluate(() => window.__show(['title', 'tag']));
  await until(async () => (await buttons.count()) === 2, 'the bar follows a Subject leaving');
  assert.deepEqual(await shown(), [
    { key: 'title', text: 'Ti', label: 'Title', pressed: 'true' },
    { key: 'tag', text: 'Ta', label: 'Tag', pressed: 'false' },
  ], 'the chosen Subject left: the first one is shown');
  assert.deepEqual(await sliders(), ['字号']);
  await frame().evaluate(() => window.__show(['title', 'tag', 'particles']));
  await until(async () => (await buttons.count()) === 3, 'the bar follows a Subject arriving');
  assert.equal(await button('particles').getAttribute('aria-pressed'), 'true', 'the chosen Subject is shown again when it returns');
  assert.deepEqual(await sliders(), ['数量']);

  // 5. Without a conflict every button has one letter.
  await frame().evaluate(() => window.__show(['title', 'particles']));
  await until(async () => (await buttons.count()) === 2, 'two Subjects left');
  assert.deepEqual((await shown()).map((b) => b.text), ['T', 'P'], 'no shared first letter: one letter each');
  // Two letters are not always enough: "Title" and "Tiles" show three, "Tag" still two.
  await frame().evaluate(() => window.__show(['title', 'tag', 'tiles']));
  await until(async () => (await buttons.count()) === 3, 'three Subjects again');
  assert.deepEqual((await shown()).map((b) => [b.text, b.label]), [['Tit', 'Title'], ['Ta', 'Tag'], ['Til', 'Tiles']], 'letters are added until the initials differ');

  // 6. A lone Subject: no bar, and the sidebar shows that Subject.
  await frame().evaluate(() => window.__show(['tag']));
  await until(async () => (await bar.count()) === 0, 'no bar for a lone Subject');
  await until(async () => (await sliders()).join() === '间距', 'the lone Subject\'s controls are shown');
  // ...and the bar returns with a second one.
  await frame().evaluate(() => window.__show(['tag', 'particles']));
  await until(async () => (await buttons.count()) === 2, 'the bar returns with a second Subject');
  assert.deepEqual(await sliders(), ['数量']);

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Initials bar: initials (capitals) and conflicts (more letters until they differ), full label on hover, switching, kept across reload, Subjects coming and going, hidden for one Subject passed');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
