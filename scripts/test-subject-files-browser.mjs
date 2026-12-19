// Run after npm run build. Current values live in the project's dialstudio/ folder (docs/adr/0002):
// a Vite + React page (scripts/fixtures/subject-files) on a real dev server with mallestudio/vite,
// driven headlessly. Dragging a slider writes the Subject's JSON file, writes are coalesced and
// never cause a hot update, a reload or a dev server restart reads the file back, an edit to the
// file shows up in the open page, and nothing goes to browser storage.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { checkChangeBeforeConnect, checkRetired } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));

// A scratch copy of the fixture inside the repo, so react and vite resolve from its node_modules.
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'subject-files-'));
fs.cpSync(path.join(root, 'scripts/fixtures/subject-files'), project, { recursive: true });
const file = path.join(project, 'dialstudio/works/default/hero.json');

const dist = (entry) => path.join(root, 'dist', entry);
async function startServer() {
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
  return server;
}

const readFile = () => JSON.parse(fs.readFileSync(file, 'utf8'));
const declared = { label: 'Hero', controls: { size: { type: 'slider', min: 0, max: 100, step: 1 } } };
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

const browser = await chromium.launch({ channel: 'chrome', headless: true });
let server = await startServer();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const open = async () => {
    await page.goto(server.resolvedUrls.local[0]);
    await page.locator('#size').waitFor();
  };
  const shown = () => page.locator('#size').innerText().then(Number);
  const slider = page.getByRole('slider', { name: 'Size', exact: true });

  await open();
  assert.equal(await shown(), 40, 'the default before anything is tuned');
  // The Subject gets its file as soon as the page runs, with its declaration for the command line.
  await until(() => readFile().values.size === 40, 'the file appears when the page registers the Subject');
  assert.deepEqual(readFile().declared, declared);

  // A drag: about half a second of pointer moves, as a hand makes them.
  const load = await page.evaluate(() => window.__load);
  await page.evaluate(() => {
    window.__longTasks = [];
    new PerformanceObserver((list) => window.__longTasks.push(...list.getEntries().map((entry) => entry.duration))).observe({ type: 'longtask' });
  });
  const writes = [];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const watcher = fs.watch(path.dirname(file), (_event, name) => { if (name === 'hero.json') writes.push(Date.now()); });
  const box = await slider.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.4, y);
  await page.mouse.down();
  const dragStart = Date.now();
  const moves = 30;
  for (let i = 1; i <= moves; i++) {
    await page.mouse.move(box.x + box.width * (0.4 + (0.35 * i) / moves), y);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  const dragTime = Date.now() - dragStart;
  const dragged = await shown();
  assert.ok(dragged > 60, `the drag moved the value (now ${dragged})`);
  await until(() => readFile().values.size === dragged, `the file holds the dragged value ${dragged}`);
  await page.waitForTimeout(500);
  watcher.close();
  // At most one write per 200 ms while values keep changing, plus the last; a write is a rename, one or two events.
  const allowed = 2 * (Math.ceil(dragTime / 200) + 2);
  assert.ok(writes.length >= 1 && writes.length <= allowed, `${moves} moves in ${dragTime} ms were coalesced (saw ${writes.length} file events, allowed ${allowed})`);
  const longTasks = await page.evaluate(() => window.__longTasks);
  assert.ok(longTasks.every((duration) => duration < 100), `no long task while dragging (${longTasks.map(Math.round).join(', ')} ms)`);
  assert.deepEqual(await page.evaluate(() => [window.__load, window.__hmr]), [load, []], 'writing the file caused no hot update or reload');

  // What is on disk: the work and Subject layers, plain JSON that diffs well in git.
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.endsWith('}\n') && text.includes('\n  "values": {'), 'pretty JSON with a trailing newline');
  assert.deepEqual(readFile(), { values: { size: dragged }, defaults: { size: 40 }, declared });
  assert.deepEqual(fs.readdirSync(path.join(project, 'dialstudio')), ['works']);
  assert.deepEqual(fs.readdirSync(path.join(project, 'dialstudio/works')), ['default']);
  assert.deepEqual(fs.readdirSync(path.join(project, 'dialstudio/works/default')), ['hero.json']);

  // Keyboard changes take the same path.
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await shown(), dragged + 1);
  await until(() => readFile().values.size === dragged + 1, 'the file follows a keyboard change');

  // A second page on the same work follows the first page's writes, and the first follows the second's.
  const other = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  other.on('pageerror', (error) => errors.push(error.message));
  await other.goto(server.resolvedUrls.local[0]);
  await other.locator('#size').waitFor();
  assert.equal(Number(await other.locator('#size').innerText()), dragged + 1, 'a second page opens on the file value');
  await page.keyboard.press('ArrowLeft');
  await until(async () => Number(await other.locator('#size').innerText()) === dragged, 'the second page follows the first page');
  await other.getByRole('slider', { name: 'Size', exact: true }).focus();
  await other.keyboard.press('ArrowRight');
  await until(async () => (await shown()) === dragged + 1, 'the first page follows the second page');
  await until(() => readFile().values.size === dragged + 1, 'the file holds the second page\'s value');
  await other.close();

  // A reload reads the file.
  await open();
  assert.equal(await shown(), dragged + 1, 'after a reload the page shows the file value');

  // The folder did not exist when this dev server started; an edit to the file it now holds still reaches the page.
  fs.writeFileSync(file, JSON.stringify({ values: { size: 7 }, defaults: { size: 40 } }, null, 2) + '\n');
  await until(async () => (await shown()) === 7, 'the open page follows an edit made before any restart');
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await until(() => readFile().values.size === 8, 'the page writes again after following an edit');
  await open();
  assert.equal(await shown(), 8, 'a reload reads the latest write');

  // So does a dev server restart.
  await server.close();
  server = await startServer();
  await open();
  assert.equal(await shown(), 8, 'after a restart the page shows the file value');

  // An edit to the file shows up in the open page, without a reload.
  const before = await page.evaluate(() => window.__load);
  fs.writeFileSync(file, JSON.stringify({ values: { size: 12 }, defaults: { size: 40 } }, null, 2) + '\n');
  await until(async () => (await shown()) === 12, 'the open page follows an edit to the file');
  assert.deepEqual(await page.evaluate(() => [window.__load, window.__hmr]), [before, []], 'the edit caused no hot update or reload');
  // The page took the edit as it is and did not write it back.
  await page.waitForTimeout(400);
  assert.deepEqual(readFile(), { values: { size: 12 }, defaults: { size: 40 } });
  // And a reload after the edit reads the edited file.
  await open();
  assert.equal(await shown(), 12, 'a reload after the edit shows the edited value');

  // A page that loads after an edit but before the watcher reports it reads the edit, and the page already open still
  // hears about it. The open page's own write first, so the next load reads the files again.
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await until(() => readFile().values.size === 13, 'the open page wrote its change');
  await page.waitForTimeout(400);
  const held = [];
  const emit = server.watcher.emit;
  server.watcher.emit = function (event, changed, ...rest) {
    if (typeof changed === 'string' && path.basename(changed) === 'hero.json') {
      held.push([event, changed, ...rest]);
      return true;
    }
    return emit.call(this, event, changed, ...rest);
  };
  // The whole file, so the later page has nothing of its own to write (a write of its own would tell every page).
  fs.writeFileSync(file, JSON.stringify({ ...readFile(), values: { size: 21 } }, null, 2) + '\n');
  const late = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  late.on('pageerror', (error) => errors.push(error.message));
  await late.goto(server.resolvedUrls.local[0]);
  await until(async () => Number(await late.locator('#size').innerText()) === 21, 'a page loaded before the watcher event reads the edit');
  await until(() => held.length > 0, 'the watcher saw the edit');
  server.watcher.emit = emit;
  for (const args of held) server.watcher.emit(...args);
  await until(async () => (await shown()) === 21, 'the page already open follows the edit the later page read on load');
  await late.close();
  assert.equal(readFile().values.size, 21, 'neither page wrote over the edit');

  // The code changes (Ticket #6): the range narrows below the tuned value and a control is added, then removed.
  // The page clamps the tuned value into the new range, and the file keeps nothing of the removed control.
  const main = path.join(project, 'main.js');
  const code = fs.readFileSync(main, 'utf8');
  fs.writeFileSync(main, code.replace("{ size: [40, 0, 100, 1] }", "{ size: [5, 0, 10, 1], gap: [3, 0, 10, 1] }"));
  await until(async () => (await shown()) === 10, 'a narrower range clamps the tuned value');
  await until(() => JSON.stringify(readFile().values) === JSON.stringify({ size: 10, gap: 3 }), 'the file holds the clamped value and the new control');
  assert.deepEqual(readFile().defaults, { size: 5, gap: 3 });
  fs.writeFileSync(main, code.replace("{ size: [40, 0, 100, 1] }", "{ size: [5, 0, 10, 1] }"));
  await until(() => JSON.stringify(readFile().values) === JSON.stringify({ size: 10 }), 'a removed control leaves the file');
  assert.deepEqual(readFile().defaults, { size: 5 });
  fs.writeFileSync(main, code);
  await until(() => JSON.stringify(readFile().defaults) === JSON.stringify({ size: 40 }), 'the original code is back');

  // A change to the file before the page's HMR socket connects (#54).
  await checkChangeBeforeConnect({ browser, url: server.resolvedUrls.local[0], file, host: 'Vite', kind: 'socket' });

  // A control removed from the code and put back (issue #74), on React.
  await checkRetired({
    browser, url: server.resolvedUrls.local[0], project, cli: path.join(root, 'dist/writer/cli.js'), host: 'Vite + React',
    code: main,
    withoutSize: (code) => code.replace("{ size: [40, 0, 100, 1] }", "{}"),
    narrowed: (code) => code.replace("{ size: [40, 0, 100, 1] }", "{ size: [40, 0, 60, 1] }"),
  });

  // Nothing went to browser storage. Putting the original code back may still be reloading this page: ask again then.
  await until(async () => JSON.stringify(await page.evaluate(() => [localStorage.length, sessionStorage.length])) === '[0,0]', 'no browser storage');
  assert.deepEqual(errors, [], 'no page errors');
  console.log('Subject files: drag, coalesced writes, reload, restart, two pages, external edit and no browser storage passed');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
