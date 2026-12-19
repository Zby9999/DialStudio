// Run after npm run build. Organizing from the command line against a running page (Ticket #10): a Vite dev server
// with mallestudio/vite serves a copy of scripts/fixtures/structure, open in the workbench, driven headlessly.
// `move`, `label`, `hint` and `section --rename` change the sidebar at once, with no reload, no hot update and no
// value changed; a Section set to start collapsed (`section --collapsed`) starts closed in the sidebar, React and
// vanilla, and `--expanded` brings back the default, open.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));
const cli = path.join(root, 'dist/writer/cli.js');

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'cli-organize-'));
fs.cpSync(path.join(root, 'scripts/fixtures/structure'), project, { recursive: true });
const readFile = (subject) => JSON.parse(fs.readFileSync(path.join(project, 'dialstudio/works/default', `${subject}.json`), 'utf8'));

const dist = (entry) => path.join(root, 'dist', entry);
const server = await createServer({
  root: project,
  configFile: false,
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

function dialstudio(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8' });
  assert.equal(result.status, 0, `mallestudio ${args.join(' ')} succeeds (${result.stderr})`);
  return result.stdout;
}
async function until(check, message, timeout = 10_000) {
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
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const errors = [];
  const bench = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  bench.on('pageerror', (error) => errors.push(error.message));
  const sidebar = bench.locator('[data-dialstudio-sidebar]');
  const stage = () => bench.frames().find((frame) => frame !== bench.mainFrame());
  /** The sidebar's controls of a Subject in order, [key, Section label or null], and each Section's open state. */
  const layout = (subject) => sidebar.evaluate((element, subject) => ({
    rows: [...element.querySelectorAll(`.dialkit-control[data-dial-panel="${subject}"]`)].map((row) => {
      const folder = row.parentElement.closest('.dialkit-folder:not(.dialkit-folder-root):not(.dialkit-folder-section)');
      return [row.getAttribute('data-dial-path'), folder ? folder.querySelector(':scope > .dialkit-folder-header .dialkit-folder-title').textContent : null];
    }),
    open: Object.fromEntries([...element.querySelectorAll('.dialkit-folder:not(.dialkit-folder-root):not(.dialkit-folder-section)')]
      .filter((folder) => folder.closest('[data-dialstudio-sidebar]'))
      .map((folder) => [folder.querySelector(':scope > .dialkit-folder-header .dialkit-folder-title').textContent, folder.getAttribute('data-open')])),
  }), subject);

  // A Section set to start collapsed before the page opens starts closed; the others start open.
  assert.equal(dialstudio('section', 'hero', '颜色', '--collapsed'), 'hero section "颜色" starts collapsed\n');
  await bench.goto(new URL('__dialstudio', base).href);
  await sidebar.locator('.dialkit-control[data-dial-panel="hero"][data-dial-path="gap"]').waitFor({ state: 'attached' });
  await until(async () => same((await layout('hero')).open, { 布局: 'true', 颜色: 'false' }), 'React: 颜色 starts collapsed, 布局 open');
  await until(() => !!readFile('hero').declared, 'the page wrote its Subject file');
  assert.equal(readFile('hero').structure.sections[1].collapsed, true, 'the page keeps the field the command wrote');

  // It opens like any Section; its controls were there all along.
  await sidebar.locator('.dialkit-folder-header', { hasText: '颜色' }).click();
  await until(async () => same((await layout('hero')).rows, [['size', null], ['radius', null], ['gap', '布局'], ['tint', '颜色']]), 'the collapsed Section opens on a click');

  // Organizing while the page runs: the sidebar follows at once, nothing reloads, no value changes.
  const load = await stage().evaluate(() => window.__load);
  const values = readFile('hero').values;
  dialstudio('move', 'hero.size', '--section', '布局', '--before', 'hero.gap');
  await until(async () => same((await layout('hero')).rows, [['radius', null], ['size', '布局'], ['gap', '布局'], ['tint', '颜色']]), 'the moved control is in its new Section, in order');
  dialstudio('label', 'hero.gap', '间隔');
  dialstudio('hint', 'hero.gap', '标题与正文之间');
  await sidebar.getByRole('slider', { name: '间隔', exact: true }).waitFor();
  await until(async () => (await sidebar.locator('.dialkit-control[data-dial-panel="hero"][data-dial-path="gap"]').getAttribute('title')) === '标题与正文之间', 'the hint is on the row');
  dialstudio('section', 'hero', '布局', '--rename', '排版');
  dialstudio('section', 'hero', '颜色', '--before', '排版');
  await until(async () => same((await layout('hero')).rows, [['radius', null], ['tint', '颜色'], ['size', '排版'], ['gap', '排版']]), 'the renamed Section, in its new place');
  assert.deepEqual(await stage().evaluate(() => [window.__load, window.__hmr]), [load, []], 'no reload and no hot update');
  await bench.waitForTimeout(300);
  assert.deepEqual(readFile('hero').values, values, 'no value changed');

  // --expanded: the Section starts open again on the next load.
  dialstudio('section', 'hero', '颜色', '--expanded');
  await bench.reload();
  await sidebar.locator('.dialkit-control[data-dial-panel="hero"][data-dial-path="gap"]').waitFor({ state: 'attached' });
  await until(async () => same((await layout('hero')).open, { 颜色: 'true', 排版: 'true' }), 'after --expanded, 颜色 starts open');

  // Vanilla: the same field, the same initial state. A page opened right after the command, before the dev server
  // has seen the file change, still ends up with the Section as the file says (Ticket #10 follow-up: it once
  // loaded the file as it was and kept the Section open). Ten rounds, so a race shows.
  for (let round = 0; round < 10; round++) {
    const collapsed = round % 2 === 0;
    dialstudio('section', 'card', '外观', collapsed ? '--collapsed' : '--expanded');
    await bench.goto(new URL('__dialstudio?page=/vanilla.html', base).href);
    await sidebar.locator('.dialkit-control[data-dial-panel="card"][data-dial-path="radius"]').waitFor({ state: 'attached' });
    await until(async () => same((await layout('card')).open, { 外观: String(!collapsed) }), `vanilla, round ${round + 1}: 外观 starts ${collapsed ? 'collapsed' : 'open'}`, 3000);
  }

  // A Section's collapsed field changed while the page is open closes or opens it at once; a person's own
  // opening and closing then wins until the field changes again.
  dialstudio('section', 'card', '外观', '--collapsed');
  await until(async () => same((await layout('card')).open, { 外观: 'false' }), 'section --collapsed closes the open Section on the running page');
  await sidebar.locator('.dialkit-folder-header', { hasText: '外观' }).click();
  await until(async () => same((await layout('card')).open, { 外观: 'true' }), 'a click still opens it');
  dialstudio('label', 'card.radius', '半径');
  await sidebar.getByRole('slider', { name: '半径', exact: true }).waitFor();
  assert.deepEqual((await layout('card')).open, { 外观: 'true' }, 'another change to the structure leaves it as the person set it');
  dialstudio('section', 'card', '外观', '--expanded');
  await bench.waitForTimeout(300);
  assert.deepEqual((await layout('card')).open, { 外观: 'true' }, '--expanded leaves an open Section open');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Command line, live organize: move, label, hint and Section rename and order reach the sidebar at once with no reload; a collapsed Section starts closed (React and vanilla), even on a page loaded right after the command, and follows a change while the page is open');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
