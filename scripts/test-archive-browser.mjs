// Run after npm run build. Archiving and restoring a Subject in the workbench (Ticket #13), on a copy of the initials
// bar's fixture (scripts/fixtures/subject-bar: Subjects title "Title", tag "Tag", particles "particles"), opened at
// /__dialstudio and driven headlessly. Checks that an archived Subject leaves the initials bar and the sidebar while
// the page keeps its values, that `dialstudio set` still reaches it, that restoring puts it back where it was with its
// values, the title bar's archive button and the bar's archived entry, a lone unarchived Subject, every Subject
// archived, and that the state is kept across a reload (it is in the Subject files).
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
      { find: /^dialstudio\/styles\.css$/, replacement: dist('styles.css') },
      { find: /^dialstudio\/store$/, replacement: dist('store/index.js') },
      { find: /^dialstudio$/, replacement: dist('index.js') },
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
  const sidebar = page.locator('[data-dialstudio-sidebar]');
  const bar = sidebar.locator('[data-dialstudio-subjects]');
  const subjects = () => bar.locator('[data-subject]').evaluateAll((els) => els.map((el) => el.dataset.subject));
  const button = (key) => bar.locator(`[data-subject="${key}"]`);
  const archivedEntry = bar.locator('[data-dialstudio-archived]');
  const archivedSubjects = () => bar.locator('[data-archived-subject]').evaluateAll((els) => els.map((el) => el.dataset.archivedSubject));
  const archiveButton = sidebar.locator('[data-dialstudio-archive]');
  const sliders = async () => (await sidebar.getByRole('slider').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))).sort();
  const text = (id) => stage.locator(`#${id}`).innerText();

  await until(async () => (await subjects()).join() === 'title,tag,particles', 'three Subjects in the bar');
  assert.equal(await archivedEntry.count(), 0, 'nothing archived: no archived entry');

  // 1. `dialstudio archive`: the Subject leaves the bar; the page is unchanged.
  run('set', 'tag.tagGap', '9');
  await until(async () => (await text('tagGap')) === '9', 'the page follows set');
  run('archive', 'tag');
  await until(async () => (await subjects()).join() === 'title,particles', 'an archived Subject leaves the bar');
  assert.equal(await text('tagGap'), '9', 'the archived Subject\'s value still applies on the page');
  assert.equal(await archivedEntry.count(), 1, 'the bar ends with the archived entry');
  assert.equal(await archivedEntry.getAttribute('aria-expanded'), 'false');
  assert.equal(await sidebar.getByRole('slider', { name: '间距', exact: true }).count(), 0, 'nor is it anywhere in the sidebar');

  // 2. `dialstudio set` on an archived Subject still reaches the page.
  run('set', 'tag.tagGap', '12');
  await until(async () => (await text('tagGap')) === '12', 'set on an archived Subject changes the page');
  // A re-declaration (a hot update, a config that changes while the page runs) keeps it archived.
  await page.frames().find((f) => f !== page.mainFrame()).evaluate(() =>
    globalThis[Symbol.for('dialkit.v2.DialStore')].updatePanel('tag', 'Tag', { tagGap: [4, 0, 30, 1] }, undefined, { retainOnUnmount: true }));
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal((await subjects()).join(), 'title,particles', 'still archived after the Subject is declared again');

  // 3. Restore from the archived entry: it comes back in its place, with its values, and is shown.
  await archivedEntry.click();
  assert.equal(await archivedEntry.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(await archivedSubjects(), ['tag']);
  assert.equal(await bar.locator('[data-archived-subject="tag"]').getAttribute('title'), '恢复「Tag」');
  await bar.locator('[data-archived-subject="tag"]').click();
  await until(async () => (await subjects()).join() === 'title,tag,particles', 'restored into its old place');
  await until(() => file('tag').structure.archived === undefined, 'restoring from the sidebar writes the file');
  assert.equal(file('tag').values.tagGap, 12, 'values unchanged');
  assert.equal(await text('tagGap'), '12');
  assert.equal(await button('tag').getAttribute('aria-pressed'), 'true', 'the restored Subject is shown');
  assert.deepEqual(await sliders(), ['间距']);
  assert.equal(await archivedEntry.count(), 0, 'nothing archived: the entry goes away');

  // 4. The title bar's archive button archives the shown Subject; the sidebar moves to the first one left.
  await button('particles').click();
  await until(async () => (await sliders()).join() === '数量', 'particles shown');
  assert.equal(await archiveButton.getAttribute('aria-label'), '归档');
  await archiveButton.click();
  await until(() => file('particles').structure?.archived === true, 'the archive button writes the file');
  await until(async () => (await subjects()).join() === 'title,tag', 'and the Subject leaves the bar');
  assert.equal(await button('title').getAttribute('aria-pressed'), 'true', 'the first Subject left is shown');
  assert.equal(await text('count'), '50', 'the page is unchanged');
  assert.equal(file('particles').values.count, 50);
  // Archiving is structure, not a value: undo does not take it back (#16).
  await sidebar.getByRole('slider', { name: '字号', exact: true }).focus();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  // It undid the last value step instead: the second `dialstudio set` on tag.
  await until(async () => (await text('tagGap')) === '9', 'Cmd+Z undoes the last value change');
  assert.equal((await subjects()).join(), 'title,tag', 'Cmd+Z does not restore an archived Subject');
  assert.equal(file('particles').structure?.archived, true);

  // 5. One Subject left unarchived: the bar stays, for the archived entry, with that one button.
  run('archive', 'title');
  await until(async () => (await subjects()).join() === 'tag', 'one unarchived Subject');
  assert.equal(await archivedEntry.count(), 1, 'the bar stays while something is archived');
  assert.deepEqual(await sliders(), ['间距']);

  // 6. The state is in the files, so a reload keeps it.
  await page.reload();
  await stage.locator('#count').waitFor();
  await until(async () => (await subjects()).join() === 'tag', 'archived Subjects stay archived after a reload');
  await archivedEntry.click();
  assert.deepEqual(await archivedSubjects(), ['title', 'particles'], 'archived Subjects listed in the page\'s order');

  // 7. Every Subject archived: the sidebar says so, and the bar keeps only the archived entry.
  run('archive', 'tag');
  await until(async () => (await subjects()).length === 0, 'no unarchived Subject');
  assert.equal(await sidebar.locator('[data-dialstudio-all-archived]').innerText(), '所有 Subject 都已归档');
  assert.deepEqual(await sliders(), [], 'no controls shown');
  assert.equal(await text('fontSize'), '32', 'the page is unchanged');
  run('restore', 'title', 'tag', 'particles');
  await until(async () => (await subjects()).join() === 'title,tag,particles', 'restore from the command line');
  assert.equal(await archivedEntry.count(), 0);

  // 8. No archived Subject and one Subject on the page: no bar, as before (#12).
  await page.frames().find((f) => f !== page.mainFrame()).evaluate(() => window.__show(['tag']));
  await until(async () => (await bar.count()) === 0, 'no bar for a lone Subject with nothing archived');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Archive: leaves bar and sidebar, page unchanged, set still applies, restore in place, title-bar button, archived entry, lone Subject, all archived, kept across reload passed');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
