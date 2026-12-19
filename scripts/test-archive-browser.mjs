// Run after npm run build. Archiving in the workbench (Tickets #13, #77), on a copy of the initials bar's fixture
// (scripts/fixtures/subject-bar: Subjects title "Title", tag "Tag", particles "particles"), opened at /__dialstudio and
// driven headlessly. Archiving and restoring go through `mallestudio` only (docs/adr/0003): the sidebar has no archive
// or restore entry and the page never writes the mark. Checks that an archived Subject leaves the initials bar and the
// sidebar while the page keeps its values, that `mallestudio set` still reaches it, that a restored Subject comes back
// where it was with its values, that a lone unarchived Subject gets no bar (#12), what the sidebar shows with every
// Subject archived, and that the state is kept across a reload (it is in the Subject files).
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { dialstudio, until } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'archive-'));
fs.cpSync(path.join(root, 'scripts/fixtures/subject-bar'), project, { recursive: true });
const file = (subject) => JSON.parse(fs.readFileSync(path.join(project, 'dialstudio/works/default', `${subject}.json`), 'utf8'));
const run = (...args) => dialstudio(cli, project, ...args);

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

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto(`${origin}/__dialstudio`);
  const stage = page.frameLocator('iframe[data-dialstudio-stage]');
  await stage.locator('#fontSize').waitFor();
  const stageFrame = () => page.frames().find((f) => f !== page.mainFrame());
  const sidebar = page.locator('[data-dialstudio-sidebar]');
  const bar = sidebar.locator('[data-dialstudio-subjects]');
  const subjects = () => bar.locator('[data-subject]').evaluateAll((els) => els.map((el) => el.dataset.subject));
  const button = (key) => bar.locator(`[data-subject="${key}"]`);
  const sliders = async () => (await sidebar.getByRole('slider').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))).sort();
  const text = (id) => stage.locator(`#${id}`).innerText();
  // No archive or restore entry anywhere in the sidebar (Ticket #77): neither #13's markers nor any control or note
  // that names archiving or restoring.
  const archiveUi = () => sidebar.evaluate((root) => {
    const found = [];
    for (const selector of ['[data-dialstudio-archive]', '[data-dialstudio-archived]', '[data-archived-subject]', '[data-dialstudio-all-archived]']) {
      if (root.querySelector(selector)) found.push(selector);
    }
    for (const el of root.querySelectorAll('button, [role="button"], a, p')) {
      const words = [el.getAttribute('aria-label'), el.getAttribute('title'), el.textContent].join(' ');
      if (/归档|恢复|archive|restore/i.test(words)) found.push(words.trim());
    }
    return found;
  });

  await until(async () => (await subjects()).join() === 'title,tag,particles', 'three Subjects in the bar');
  assert.deepEqual(await archiveUi(), [], 'no archive entry with nothing archived');
  assert.equal(await stageFrame().evaluate(() => typeof globalThis[Symbol.for('dialkit.v2.DialStore')].setArchived), 'undefined',
    'the page\'s store has no way to write the archived mark');

  // 1. `mallestudio archive`: the Subject leaves the bar and the sidebar; the page is unchanged; no entry appears.
  run('set', 'tag.tagGap', '9');
  await until(async () => (await text('tagGap')) === '9', 'the page follows set');
  run('archive', 'tag');
  await until(async () => (await subjects()).join() === 'title,particles', 'an archived Subject leaves the bar');
  assert.equal(await text('tagGap'), '9', 'the archived Subject\'s value still applies on the page');
  assert.equal(await sidebar.getByRole('slider', { name: '间距', exact: true }).count(), 0, 'nor is it anywhere in the sidebar');
  assert.deepEqual(await archiveUi(), [], 'no archived or restore entry while something is archived');

  // 2. `mallestudio set` on an archived Subject still reaches the page.
  run('set', 'tag.tagGap', '12');
  await until(async () => (await text('tagGap')) === '12', 'set on an archived Subject changes the page');
  // A re-declaration (a hot update, a config that changes while the page runs) keeps it archived.
  await stageFrame().evaluate(() =>
    globalThis[Symbol.for('dialkit.v2.DialStore')].updatePanel('tag', 'Tag', { tagGap: [4, 0, 30, 1] }, undefined, { retainOnUnmount: true }));
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal((await subjects()).join(), 'title,particles', 'still archived after the Subject is declared again');

  // 3. The page writes values only: a change in the sidebar leaves the archived mark as the command line wrote it.
  await button('title').click();
  await sidebar.getByRole('slider', { name: '字号', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await until(() => file('title').values.fontSize === 33, 'a sidebar change is written');
  assert.equal(file('title').structure?.archived, undefined, 'the page does not mark what it writes');
  assert.equal(file('tag').structure.archived, true, 'the archived Subject\'s file keeps its mark');

  // 4. `mallestudio restore`: back in its old place, with its values.
  run('restore', 'tag');
  await until(async () => (await subjects()).join() === 'title,tag,particles', 'restored into its old place');
  assert.equal(file('tag').values.tagGap, 12, 'values unchanged');
  assert.equal(await text('tagGap'), '12');
  await button('tag').click();
  assert.deepEqual(await sliders(), ['间距']);

  // 5. One Subject left unarchived: no initials bar, as for a lone Subject (#12); the sidebar shows that Subject.
  run('archive', 'title', 'particles');
  await until(async () => (await bar.count()) === 0, 'no bar with one unarchived Subject');
  await until(async () => (await sliders()).join() === '间距', 'the one unarchived Subject is shown');
  assert.deepEqual(await archiveUi(), []);

  // 6. The state is in the files, so a reload keeps it.
  await page.reload();
  await stage.locator('#count').waitFor();
  await until(async () => (await sliders()).join() === '间距', 'archived Subjects stay archived after a reload');
  assert.equal(await bar.count(), 0);

  // 7. Every Subject archived: the sidebar is empty, as for a page with no Subjects. No bar, no controls, no note.
  run('archive', 'tag');
  await until(async () => (await sliders()).length === 0, 'no controls with every Subject archived');
  assert.equal(await bar.count(), 0, 'no bar');
  assert.equal((await sidebar.locator('.dialstudio-sidebar-body').innerText()).trim(), '', 'nothing else in the sidebar either');
  // The collapse button lives in the panel's title bar; with no panel it is back in the sidebar's header.
  const collapse = page.getByRole('button', { name: 'Collapse sidebar' });
  assert.ok(await collapse.isVisible(), 'the sidebar can still be collapsed');
  assert.equal(await collapse.evaluate((el) => el.parentElement.className), 'dialstudio-sidebar-header');
  assert.equal(await text('fontSize'), '33', 'the page is unchanged');
  run('restore', 'title', 'tag', 'particles');
  await until(async () => (await subjects()).join() === 'title,tag,particles', 'restore from the command line');
  await until(async () => (await collapse.evaluate((el) => el.parentElement.className)) === 'dialstudio-collapse-slot', 'the collapse button is back in the title bar');
  assert.deepEqual(await archiveUi(), []);

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Archive (command line only): no sidebar entry, leaves bar and sidebar, page unchanged, set still applies, page writes values only, restore in place, lone Subject without bar, all archived, kept across reload passed');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
