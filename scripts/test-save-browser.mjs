// Run after npm run build. Saving (Ticket #15) against a running page: a Vite dev server with mallestudio/vite serves a
// copy of scripts/fixtures/save, open in the workbench, driven headlessly. The page's Subject files start with values
// off their defaults. Changing values (dragging, `mallestudio set`, a reset, undo) never touches the source. After
// `mallestudio save`, and after the sidebar's Save changes, each control's default dot sits at its value and the reset
// buttons are gone, with the values unchanged; the source and the Subject file's `defaults` say the same; a value whose
// declaration can't be written keeps its default and is reported. React takes the source change as a hot update (as
// Fast Refresh does: its values never leave what they were), vanilla as a reload.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { clickSaveWhileBusy } from './lib/cli-workbench.mjs';
import { duringPublication } from './lib/paused-publication.mjs';
import { dragSize, listWorks, sizeSlider } from './lib/studio-workbench.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));
const cli = path.join(root, 'dist/writer/cli.js');

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'save-'));
fs.cpSync(path.join(root, 'scripts/fixtures/save'), project, { recursive: true });
const subjectFile = (key) => JSON.parse(fs.readFileSync(path.join(project, `dialstudio/works/default/${key}.json`), 'utf8'));
const source = (name) => fs.readFileSync(path.join(project, name), 'utf8');
const original = (name) => fs.readFileSync(path.join(root, 'scripts/fixtures/save', name), 'utf8');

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
      { find: /^mallestudio\/vanilla\/styles\.css$/, replacement: dist('vanilla/styles.css') },
      { find: /^mallestudio\/vanilla$/, replacement: dist('vanilla/index.js') },
      { find: /^mallestudio\/styles\.css$/, replacement: dist('styles.css') },
      { find: /^mallestudio\/store$/, replacement: dist('store/index.js') },
      { find: /^mallestudio$/, replacement: dist('index.js') },
    ],
  },
});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');

function dialstudio(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}
async function until(check, message, timeout = 10_000) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      if (await check()) return;
    } catch {}
    if (Date.now() > end) assert.fail(typeof message === 'function' ? await message() : message);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
/** `text` with each [before, after] replaced once, failing if a `before` is not there. */
function edited(text, ...changes) {
  for (const [before, after] of changes) {
    assert.ok(text.includes(before), `the fixture has ${before}`);
    text = text.replace(before, after);
  }
  return text;
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); if (process.env.DEBUG_SAVE) console.log('[page]', message.type(), message.text()); });
  const sidebar = page.locator('[data-dialstudio-sidebar]');
  const stage = () => page.frames().find((frame) => frame !== page.mainFrame());
  const store = (fn, arg) => stage().evaluate(fn, arg);
  const values = (subject) => store((id) => globalThis[Symbol.for('dialkit.v2.DialStore')].getValues(id), subject);
  /** Where a slider's default dot sits along its track, in percent (its `left` is `clamp(2px, <p>%, calc(100% - 2px))`). */
  const dot = async (name) => {
    const left = await sidebar.getByRole('slider', { name, exact: true }).locator('.dialkit-slider-default').evaluate((element) => element.style.left);
    return Number(/([-\d.]+)%/.exec(left)?.[1]);
  };
  /** The controls that show a reset button, by label. */
  const resets = async () => (await sidebar.locator('button[aria-label^="Reset "]').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))))
    .map((name) => /^Reset (.*) to default$/.exec(name)[1]).sort();
  const saveButton = sidebar.locator('button[data-action="save"]');

  // ---------- React, in the workbench sidebar ----------
  await page.goto(`${origin}/__dialstudio`);
  await sidebar.getByRole('slider', { name: '大小', exact: true }).waitFor();
  await until(() => subjectFile('card').declared, 'the page wrote its declaration into the Subject file');
  assert.equal(await dot('大小'), 40, 'the dot starts at the old default');
  assert.equal(await dot('内边距 左边距'), 25, "the pair value's dot starts at its old default (16 of 0–64)");
  assert.deepEqual(await resets(), ['入场', '强调色', '显示', '阴影'].sort(), 'every control without a track that is off its default has a reset button');

  // Without a save nothing writes the source: a drag, an agent's set, a reset and its undo change values only.
  const slider = sidebar.getByRole('slider', { name: '大小', exact: true });
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 10 });
  await page.mouse.up();
  await until(async () => (await values('card')).size < 50, 'the drag changed the value');
  // A value the user changed a moment ago and not yet written wins over a set: wait for the drag to be kept.
  await until(() => subjectFile('card').values.size < 50, 'the drag is kept in the file');
  assert.equal(dialstudio('set', 'card.size', '70').code, 0);
  await until(async () => (await values('card')).size === 70, 'set reaches the page');
  await sidebar.getByRole('button', { name: 'Reset 显示 to default', exact: true }).click();
  await until(async () => (await values('card')).visible === true, 'the reset sets the default');
  await page.keyboard.press('Meta+z');
  await until(async () => (await values('card')).visible === false, 'undo puts the value back');
  await until(() => subjectFile('card').values.visible === false && subjectFile('card').values.size === 70, 'the values are kept in the file');
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(source('card.js'), original('card.js'), 'no change to a value touched the source');
  assert.equal(source('main.js'), original('main.js'));

  // mallestudio save, with the page running: a hot update brings the new defaults; the values never move.
  await store(() => {
    const dial = globalThis[Symbol.for('dialkit.v2.DialStore')];
    window.__seen = [];
    dial.subscribe('card', () => window.__seen.push(dial.getValues('card').size));
  });
  const load = await store(() => window.__load);
  const before = await values('card');
  const saved = dialstudio('save', 'card');
  assert.equal(saved.code, 1, `one value is not saved (${saved.err})`);
  assert.equal(saved.out, [
    'card "Card": saved 5 of 6 values (card.js)',
    '  card.size 40 → 70',
    '  card.accent "#ff0000" → "var(--brand)" (a color token reference is a color only in the explicit form, so it became { type: \'color\' })',
    '  card.visible true → false',
    '  card.enter {"type":"spring","visualDuration":0.4,"bounce":0.2} → {"type":"spring","visualDuration":0.8,"bounce":0.5}',
    '  card.padLeft 16 → 30',
    '  not saved: card.shadow "#000000" → "#444444": the value comes from SHADOW, which is exported; not changed',
    '',
  ].join('\n'));
  await until(async () => (await dot('大小')) === 70, async () => `the dot moves to the saved value (at ${await dot('大小')})`);
  assert.equal(await dot('内边距 左边距'), 46.875, "the pair value's dot moves too (30 of 0–64)");
  await until(async () => JSON.stringify(await resets()) === JSON.stringify(['阴影']), async () => `only the control that was not saved keeps its reset button: ${await resets()}`);
  assert.equal(await store(() => window.__load), load, 'a hot update, not a reload');
  assert.deepEqual(await values('card'), before, 'the values are what they were');
  assert.ok((await store(() => window.__seen)).every((size) => size === 70), `the value never left 70 on the way: ${await store(() => window.__seen)}`);
  assert.equal(source('card.js'), edited(original('card.js'),
    ['size: [40, 0, 100, 1]', 'size: [70, 0, 100, 1]'],
    ["accent: '#ff0000'", "accent: { type: 'color', default: 'var(--brand)' }"],
    ['visible: true', 'visible: false'],
    ['visualDuration: 0.4, bounce: 0.2', 'visualDuration: 0.8, bounce: 0.5'],
    ['of: { padLeft: 16, padRight: 16 }', 'of: { padLeft: 30, padRight: 16 }'],
  ), 'the source declares the values as defaults, shadow excepted');
  await until(() => {
    const file = subjectFile('card');
    return JSON.stringify(file.defaults) === JSON.stringify({ ...file.values, shadow: '#000000' });
  }, () => `the file's defaults are what the source declares: ${JSON.stringify(subjectFile('card').defaults)}`);

  // The sidebar's Save changes: the same for values tuned since, a pair's value among them.
  assert.equal(dialstudio('set', 'card.size', '55', 'card.visible', 'true', 'card.accent', '#00ff00', 'card.padRight', '20').code, 0);
  await until(async () => (await values('card')).padRight === 20, 'the values reach the page');
  assert.deepEqual(await resets(), ['强调色', '显示', '阴影'].sort());
  await saveButton.click();
  // The sidebar's Save is a square icon button: its tooltip says what was saved. The pointer stays on it, so Dialkit's
  // tooltip holds the title in data-dial-title (src/tooltip.ts).
  const saveTitle = async () => (await saveButton.getAttribute('title')) ?? (await saveButton.getAttribute('data-dial-title'));
  await until(async () => (await saveButton.getAttribute('data-state')) === 'partial' && (await saveTitle())?.startsWith('Saved 4 of 5'), async () => `Save says "Saved 4 of 5": ${await saveButton.getAttribute('data-state')} (${await saveTitle()})`);
  assert.match(await saveTitle(), /\nshadow: the value comes from SHADOW, which is exported; not changed$/, 'it says which value was not saved and why');
  await until(async () => (await dot('大小')) === 55, async () => `the dot moves to the saved value (at ${await dot('大小')})`);
  assert.equal(await dot('内边距 右边距'), 31.25, "the pair value's dot moves too (20 of 0–64)");
  await until(async () => JSON.stringify(await resets()) === JSON.stringify(['阴影']), async () => `the reset buttons are gone: ${await resets()}`);
  assert.equal(source('card.js'), edited(original('card.js'),
    ['size: [40, 0, 100, 1]', 'size: [55, 0, 100, 1]'],
    ["accent: '#ff0000'", "accent: { type: 'color', default: '#00ff00' }"],
    ['visualDuration: 0.4, bounce: 0.2', 'visualDuration: 0.8, bounce: 0.5'],
    ['of: { padLeft: 16, padRight: 16 }', 'of: { padLeft: 30, padRight: 20 }'],
  ), 'Save changes wrote the new defaults');
  await until(() => {
    const file = subjectFile('card');
    return JSON.stringify(file.defaults) === JSON.stringify({ ...file.values, shadow: '#000000' });
  }, () => `the file's defaults follow: ${JSON.stringify(subjectFile('card').defaults)}`);

  // ---------- vanilla, in the workbench sidebar: the source change reloads the page ----------
  await page.goto(`${origin}/__dialstudio?page=/vanilla.html`);
  await sidebar.getByRole('slider', { name: '模糊', exact: true }).waitFor();
  await until(() => subjectFile('scene').declared, 'the vanilla page wrote its declaration');
  assert.equal(await dot('模糊'), 20);
  assert.equal(await dot('外边距 上边距'), 20);
  assert.deepEqual(await resets(), ['淡入', '色调'].sort());
  const sceneValues = await values('scene');
  const vanillaSaved = dialstudio('save', 'scene');
  assert.equal(vanillaSaved.code, 0, vanillaSaved.err);
  assert.equal(vanillaSaved.out.split('\n')[0], 'scene "Scene": saved 4 values (vanilla.js)');
  await until(async () => (await dot('模糊')) === 60, async () => `the vanilla dot moves to the saved value (at ${await dot('模糊')})`, 15_000);
  assert.equal(await dot('外边距 上边距'), 50);
  assert.deepEqual(await resets(), [], 'no reset buttons left');
  assert.deepEqual(await values('scene'), sceneValues, 'the values came back the same');
  assert.deepEqual(subjectFile('scene').defaults, subjectFile('scene').values);

  assert.equal(dialstudio('set', 'scene.blur', '6', 'scene.tint', '--brand').code, 0);
  await until(async () => (await values('scene')).blur === 6, 'set reaches the vanilla page');
  await saveButton.click();
  await until(async () => (await dot('模糊')) === 30, async () => `Save changes moves the vanilla dot (at ${await dot('模糊')})`, 15_000);
  await until(async () => (await resets()).length === 0, 'and leaves no reset button');
  assert.ok(source('vanilla.js').includes('blur: [6, 0, 20, 1]') && source('vanilla.js').includes("tint: { type: 'color', default: 'var(--brand)' }"), source('vanilla.js'));
  await until(() => JSON.stringify(subjectFile('scene').defaults) === JSON.stringify(subjectFile('scene').values), "the vanilla Subject file's defaults follow");

  // Reverse the CLI/workbench race. Add owns the project guard before Save
  // reads card.js. This fixture accepts the hot update without a full reload.
  // Place the shared module next to the CLI's Subject file. File location
  // must never decide whether two source writers coordinate.
  await page.goto('about:blank');
  await server.close();
  const sharedModule = 'dialstudio/works/night/card.js';
  fs.mkdirSync(path.dirname(path.join(project, sharedModule)), { recursive: true });
  fs.renameSync(path.join(project, 'card.js'), path.join(project, sharedModule));
  fs.writeFileSync(path.join(project, 'main.js'), source('main.js').replaceAll('./card.js', './' + sharedModule));
  listWorks(project, 'day', 'night');
  const namedCard = id => JSON.parse(source(`dialstudio/works/${id}/card.json`));
  await server.restart();
  await page.goto(new URL('__dialstudio?work=day', server.resolvedUrls.local[0]).href);
  const rendered = async () => Number(await page.frameLocator('iframe[data-dialstudio-stage]').locator('#size').innerText());
  await until(async () => namedCard('day').defaults.size === 55 && await rendered() === 55 &&
    await sizeSlider(page).getAttribute('aria-valuenow') === '55', 'the restarted server rendered the shared module');
  await server.waitForRequestsIdle();
  const current = await dragSize(page, 0.85);
  await until(async () => await rendered() === current && namedCard('day').values.size === current, 'day kept its drag');
  const beforeAdd = source(sharedModule);
  const add = ['add', 'card.glow', 'slider', '7', '0', '20', '--label', '光晕', '--work=night'];
  await duringPublication(project, sharedModule, add, () => clickSaveWhileBusy(project, saveButton, () => source(sharedModule)));
  await until(async () => await saveButton.getAttribute('data-state') === 'failed',
    async () => `Save should report the source conflict, saw ${await saveTitle()}`);
  assert.match(await saveTitle(), /card\.js.*changed on disk/);
  const withGlow = source(sharedModule);
  assert.match(withGlow, /glow: \[7, 0, 20\]/);
  assert.equal(withGlow.replace(/^ +glow: .*\n/m, ''), beforeAdd);
  assert.equal(namedCard('night').values.glow, 7);
  assert.equal(namedCard('night').structure.controls.glow.label, '光晕');
  await until(() => namedCard('day').defaults.glow === 7, 'day received the shared declaration');
  assert.equal(namedCard('day').defaults.size, 55);
  assert.equal(namedCard('day').values.size, current);
  assert.equal(await rendered(), current);
  assert.equal(await sizeSlider(page).getAttribute('aria-valuenow'), String(current));
  await saveButton.click();
  await until(() => namedCard('day').defaults.size === current, 'a retry saves the drag after the hot update');
  assert.equal(source(sharedModule), withGlow.replace('size: [55,', 'size: [' + current + ','));
  console.log('Named workbench Save visibly refuses stale source after CLI Add, then saves the drag without losing Add.');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Save: no value change touches the source; mallestudio save and the sidebar\'s Save changes move the default dots and remove the reset buttons (React hot update, vanilla reload), the file\'s defaults follow, a value that can\'t be saved is reported');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
