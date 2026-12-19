// Run after npm run build. Structure is data (Ticket #8, docs/adr/0003): a Vite dev server with mallestudio/vite
// serves scripts/fixtures/structure (a React page, a vanilla page and a page of broken declarations), driven
// headlessly. Sections, labels and hints come from the Subject's file; changing them there changes the sidebar
// without a reload or a hot update and without touching any value; values are reached by the flat path whatever
// the Section; broken declarations fail in development, naming where.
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
const project = fs.mkdtempSync(path.join(scratch, 'structure-'));
fs.cpSync(path.join(root, 'scripts/fixtures/structure'), project, { recursive: true });
const works = path.join(project, 'dialstudio/works/default');
const readFile = (subject) => JSON.parse(fs.readFileSync(path.join(works, `${subject}.json`), 'utf8'));
/** Change a Subject's file the way a person or a command does: read it, change it, write it whole. */
function editFile(subject, change) {
  const file = readFile(subject);
  change(file);
  const target = path.join(works, `${subject}.json`);
  fs.writeFileSync(`${target}.tmp`, JSON.stringify(file, null, 2) + '\n');
  fs.renameSync(`${target}.tmp`, target);
}

const dist = (entry) => path.join(root, 'dist', entry);
const server = await createServer({
  root: project,
  configFile: false,
  // Silent: the broken declarations below are meant to throw, and Vite would print each one.
  logLevel: 'silent',
  clearScreen: false,
  server: { host: '127.0.0.1', port: 0, strictPort: false },
  plugins: [dialkit()],
  resolve: {
    alias: [
      { find: /^mallestudio\/styles\.css$/, replacement: dist('styles.css') },
      { find: /^mallestudio\/vanilla\/styles\.css$/, replacement: dist('vanilla/styles.css') },
      { find: /^mallestudio\/vanilla$/, replacement: dist('vanilla/index.js') },
      { find: /^mallestudio\/store$/, replacement: dist('store/index.js') },
      { find: /^mallestudio$/, replacement: dist('index.js') },
    ],
  },
});
await server.listen();
const base = server.resolvedUrls.local[0];

async function until(check, message, timeout = 5000) {
  const end = Date.now() + timeout;
  let last;
  for (;;) {
    try {
      last = await check();
      if (last === true) return;
    } catch (error) {
      last = error.message;
    }
    if (Date.now() > end) assert.fail(`${message} (last: ${JSON.stringify(last)})`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** The controls of a Subject as its panel shows them, in order: [key, Section label or null]. */
const layout = (page, subject) => page.evaluate((subject) => [...document.querySelectorAll(`.dialkit-control[data-dial-panel="${subject}"]`)].map((row) => {
  const folder = row.parentElement.closest('.dialkit-folder:not(.dialkit-folder-root):not(.dialkit-folder-section)');
  return [row.getAttribute('data-dial-path'), folder ? folder.querySelector(':scope > .dialkit-folder-header .dialkit-folder-title').textContent : null];
}), subject);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  // ---------- React ----------
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  const warnings = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'warning') warnings.push(message.text()); });
  await page.goto(base);
  await page.locator('#first').waitFor();
  const shown = () => page.locator('#first').innerText();
  const load = await page.evaluate(() => window.__load);
  await until(async () => same(await layout(page, 'hero'), [['size', null], ['radius', null], ['gap', '布局'], ['tint', '颜色']]),
    'the panel shows the Sections of hero.json: controls in no Section first, in declaration order, then each Section');

  // Labels and hints are the file's; the hint is the row's title, shown on hover by Dialkit's tooltip (src/tooltip.ts),
  // which keeps it in data-dial-title while the pointer is on the row.
  const size = page.getByRole('slider', { name: '大小', exact: true });
  assert.equal(await size.getAttribute('aria-valuenow'), '60', 'the label 大小 names the size control, holding the file\'s value');
  assert.equal(await page.getByRole('slider', { name: '间距', exact: true }).count(), 1);
  await size.hover();
  const hovered = await page.evaluate(() => {
    const { x, y, width, height } = document.querySelector('[data-dial-panel="hero"][data-dial-path="size"] [role="slider"]').getBoundingClientRect();
    const hinted = document.elementFromPoint(x + width / 2, y + height / 2)?.closest('[title], [data-dial-title]');
    return hinted?.getAttribute('title') ?? hinted?.getAttribute('data-dial-title');
  });
  assert.equal(hovered, '主标题的字号', 'hovering the control reaches its hint');
  assert.equal(await page.locator('[data-dial-path="gap"]').getAttribute('title'), null, 'a control without a hint has no title');

  // A control without a label shows its key and is warned about in development.
  assert.equal(await page.getByRole('slider', { name: 'Radius', exact: true }).count(), 1, 'radius has no label, so its key is shown');
  assert.ok(warnings.some((text) => text.includes('Subject "hero": radius has no label')), `a warning names the unlabeled control (warnings: ${JSON.stringify(warnings)})`);
  assert.ok(!warnings.some((text) => /size|gap|tint/.test(text) && text.includes('no label')), 'labeled controls are not warned about');

  // The Subject rendered in two places shares one set of values.
  assert.equal(await page.locator('#second').innerText(), await shown(), 'both places show the same values');
  await size.focus();
  await page.keyboard.press('ArrowRight');
  await until(async () => (await shown()).startsWith('61 ') && (await page.locator('#second').innerText()).startsWith('61 '), 'a change reaches both places');
  await until(() => readFile('hero').values.size === 61, 'the change is kept in the file');

  // Moving and reordering in the file changes the sidebar, with no reload, no hot update and no value changed.
  const valuesBefore = readFile('hero').values;
  const shownBefore = await shown();
  editFile('hero', (file) => {
    file.structure.sections = [
      { label: '颜色', controls: ['tint', 'gap'] },
      { label: '布局', controls: ['size'] },
    ];
  });
  await until(async () => same(await layout(page, 'hero'), [['radius', null], ['tint', '颜色'], ['gap', '颜色'], ['size', '布局']]),
    'the sidebar follows the file: Section order, membership and order inside a Section');
  assert.deepEqual(await page.evaluate(() => [window.__load, window.__hmr]), [load, []], 'no reload and no hot update');
  assert.equal(await shown(), shownBefore, 'the page reads the same values: the path is the Subject key and the control key, whatever the Section');
  await page.waitForTimeout(400);
  assert.deepEqual(readFile('hero').values, valuesBefore, 'no value changed in the file');
  assert.equal(readFile('hero').structure.sections[0].label, '颜色', 'the page did not write its old structure back');

  // The value is still reached by the same flat path once its control is in a Section.
  editFile('hero', (file) => { file.values.size = 70; });
  await until(async () => (await shown()).startsWith('70 '), 'hero.size reaches the page from inside a Section');
  await size.focus();
  await page.keyboard.press('ArrowLeft');
  await until(async () => (await shown()).startsWith('69 '), 'the control in its Section still changes hero.size');
  await until(() => readFile('hero').values.size === 69, 'and the file holds it');

  // Renaming a label changes what the sidebar shows and nothing else.
  const beforeRename = readFile('hero').values;
  editFile('hero', (file) => {
    file.structure.controls.size = { label: '字号', hint: '标题文字的大小' };
    file.structure.controls.radius = { label: '圆角' };
  });
  const renamed = page.getByRole('slider', { name: '字号', exact: true });
  await renamed.waitFor({ timeout: 5000 });
  assert.equal(await renamed.getAttribute('aria-valuenow'), '69', 'the renamed control keeps its value');
  assert.equal(await page.getByRole('slider', { name: '大小', exact: true }).count(), 0, 'the old label is gone');
  assert.equal(await page.getByRole('slider', { name: '圆角', exact: true }).count(), 1, 'a label added in the file appears');
  assert.equal(await page.locator('[data-dial-path="size"]').getAttribute('title'), '标题文字的大小', 'the new hint too');
  await page.waitForTimeout(400);
  assert.deepEqual(readFile('hero').values, beforeRename, 'renaming kept every value');
  assert.ok((await shown()).startsWith('69 '));
  assert.deepEqual(await page.evaluate(() => [window.__load, window.__hmr]), [load, []], 'still no reload and no hot update');

  // The workbench's sidebar shows the same Sections and labels.
  const bench = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  bench.on('pageerror', (error) => errors.push(error.message));
  await bench.goto(new URL('__dialstudio', base).href);
  await bench.frameLocator('iframe').locator('#first').waitFor();
  await until(async () => same(await layout(bench, 'hero'), [['radius', null], ['tint', '颜色'], ['gap', '颜色'], ['size', '布局']]), 'the workbench sidebar shows the Sections');
  assert.equal(await bench.getByRole('slider', { name: '字号', exact: true }).count(), 1, 'and the labels');
  await bench.close();

  // ---------- vanilla ----------
  const vanilla = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  vanilla.on('pageerror', (error) => errors.push(error.message));
  await vanilla.goto(new URL('vanilla.html', base).href);
  const vanillaLoad = await vanilla.evaluate(() => window.__load);
  await until(async () => same(await layout(vanilla, 'card'), [['radius', null], ['opacity', '外观']]), 'the vanilla panel shows its Sections');
  assert.equal(await vanilla.getByRole('slider', { name: '圆角', exact: true }).count(), 1, 'labels from the file');
  assert.equal(await vanilla.locator('[data-dial-path="radius"]').getAttribute('title'), '卡片四角', 'hints from the file');
  editFile('card', (file) => {
    file.structure.sections = [{ label: '形状', controls: ['radius', 'opacity'] }];
    file.structure.controls.opacity.label = '透明';
  });
  await until(async () => same(await layout(vanilla, 'card'), [['radius', '形状'], ['opacity', '形状']]), 'the vanilla panel follows the file');
  await until(async () => (await vanilla.getByRole('slider', { name: '透明', exact: true }).count()) === 1, 'and its labels');
  assert.equal(await vanilla.locator('#app').innerText(), '12 1', 'values unchanged');
  assert.deepEqual(await vanilla.evaluate(() => [window.__load, window.__hmr]), [vanillaLoad, []], 'no reload and no hot update');

  assert.deepEqual(errors, [], 'no page errors');

  // ---------- broken declarations ----------
  const cases = {
    'no-key': /useDialKit\("Hero", …\): the Subject has no key/,
    'no-label': /useDialKit\(…, \{ id: "broken" \}\)|useDialKit\("", …, \{ id: "broken" \}\): the Subject has no label/,
    nested: /broken\.layout is a group of controls in code/,
    dot: /broken\.layout\.gap: a control key can't contain "\."/,
    duplicate: /Subject key "broken" is declared twice with different controls or labels \("Hero" and "Backdrop"\)/,
    'duplicate-later': /Subject key "broken" is declared twice with different controls or labels \("Hero" and "Backdrop"\)/,
    pad: /broken\.offset: the XY pad \(type: 'pad'\) was removed\. Use a pair: offset: \{ type: 'pair', of: \{ offsetX: \[0\.5, 0, 1, 0\.1\], offsetY: \[0, -1, 1, 0\.01\] \} \}, read as broken\.offsetX and broken\.offsetY/,
    'vanilla-pad': /brokenCard\.anchor: the XY pad \(type: 'pad'\) was removed\. Use a pair: anchor: \{ type: 'pair', of: \{ anchorX: \[0, -1, 1, 0\.01\], anchorY: \[0, -1, 1, 0\.01\] \} \}, read as brokenCard\.anchorX and brokenCard\.anchorY/,
    'vanilla-no-key': /createDialKit\("Card", …\): the Subject has no key/,
    'vanilla-nested': /brokenCard\.shadow is a group of controls in code/,
    'vanilla-duplicate': /Subject key "brokenCard" is declared twice with different controls or labels \("Card" and "Card two"\)/,
  };
  for (const [name, expected] of Object.entries(cases)) {
    const broken = await browser.newPage();
    const thrown = [];
    broken.on('pageerror', (error) => thrown.push(`${error.name}: ${error.message}\n${error.stack ?? ''}`));
    await broken.goto(new URL(`errors.html?case=${name}`, base).href);
    await until(() => thrown.some((text) => expected.test(text)), `${name}: the declaration fails in development, naming where`);
    const error = thrown.find((text) => expected.test(text));
    assert.ok(error.startsWith('SubjectDeclarationError: [mallestudio] '), `${name}: a SubjectDeclarationError (${error})`);
    if (name.startsWith('vanilla') || name === 'duplicate-later') assert.match(error, /errors\.js/, `${name}: the stack points at the declaring call`);
    await broken.close();
  }

  console.log('Structure as data: Sections, labels and hints from the file, live, with values untouched; one Subject in two places; React, vanilla and the workbench; 11 broken declarations refused');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
