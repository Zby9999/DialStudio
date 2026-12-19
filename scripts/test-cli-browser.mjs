// Run after npm run build. `mallestudio set` against a running page (Ticket #7): a Vite dev server with
// mallestudio/vite serves scripts/fixtures/cli-live (a React page and a vanilla page), driven headlessly.
// The command changes the file; the open page shows the new value without a reload or a hot update and
// highlights that control; a control the user is dragging keeps the user's value.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { listWorks } from './lib/studio-workbench.mjs';
import { checkWorkCommands, checkRedirectedImport, heroControls, heroConfig } from './lib/cli-workbench.mjs';
import { heroFileText } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));
const cli = path.join(root, 'dist/writer/cli.js');

// A scratch copy of the fixture inside the repo, so react and vite resolve from its node_modules.
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'cli-live-'));
fs.cpSync(path.join(root, 'scripts/fixtures/cli-live'), project, { recursive: true });
const works = path.join(project, 'dialstudio/works/default');
const readFile = (subject) => JSON.parse(fs.readFileSync(path.join(works, `${subject}.json`), 'utf8'));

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
      { find: /^mallestudio\/vanilla\/styles\.css$/, replacement: dist('vanilla/styles.css') },
      { find: /^mallestudio\/vanilla$/, replacement: dist('vanilla/index.js') },
      { find: /^mallestudio\/store$/, replacement: dist('store/index.js') },
      { find: /^mallestudio$/, replacement: dist('index.js') },
    ],
  },
  build: { rollupOptions: { input: { main: path.join(project, 'index.html'), vanilla: path.join(project, 'vanilla.html') } } },
});
await server.listen();
const base = server.resolvedUrls.local[0];

function dialstudio(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8' });
  assert.equal(result.status, 0, `mallestudio ${args.join(' ')} succeeds (${result.stderr})`);
  return result.stdout;
}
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

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(base);
  await page.locator('#size').waitFor();
  const shown = (id) => page.locator(`#${id}`).innerText().then(Number);
  const row = (path) => page.locator(`.dialkit-control[data-dial-panel="hero"][data-dial-path="${path}"]`);
  // Every flash this page shows, by control, recorded as it happens so a short one is not missed.
  await page.evaluate(() => {
    window.__flashes = [];
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.target.hasAttribute('data-dial-flash')) window.__flashes.push(record.target.getAttribute('data-dial-path'));
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-dial-flash'] });
  });
  const flashes = () => page.evaluate(() => window.__flashes.splice(0));

  // The page gave its Subject a file on load; the command line lists it.
  await until(() => readFile('hero').declared, 'the running page wrote the Subject file');
  // No structure yet: the controls have no label (the sidebar shows their keys) and no Section.
  assert.equal(dialstudio('list'), 'hero "Hero"\n  size (no label) = 40 (default) slider 0..100 step 1\n  gap (no label) = 8 (default) slider 0..32 step 1\n');

  // set: the open page shows it, without a reload or a hot update, and the file holds it.
  const load = await page.evaluate(() => window.__load);
  const started = Date.now();
  assert.equal(dialstudio('set', 'hero.size', '70'), 'hero.size 40 → 70\n');
  await until(async () => (await shown('size')) === 70, 'the running page shows the value set by the command');
  const latency = Date.now() - started;
  assert.equal(readFile('hero').values.size, 70, 'the file holds the new value');
  // The same text as the Next.js and bundler-free hosts write for the same Subject (scripts/lib/host-checks.mjs).
  assert.equal(fs.readFileSync(path.join(works, 'hero.json'), 'utf8'), heroFileText({ size: 70, gap: 8 }), 'the file\'s text, as on every host');
  assert.deepEqual(await page.evaluate(() => [window.__load, window.__hmr]), [load, []], 'no reload and no hot update');
  assert.equal(await page.getByRole('slider', { name: 'Size', exact: true }).getAttribute('aria-valuenow'), '70', 'the control shows it too');

  // The control the command changed flashes, briefly; the other does not.
  await until(async () => (await flashes()).includes('size'), 'the Size control flashed');
  await until(async () => (await row('size').getAttribute('data-dial-flash')) === null, 'the flash ends', 3000);
  assert.deepEqual(await flashes(), [], 'nothing else flashed');
  // A value set again mid-flash restarts it.
  dialstudio('set', 'hero.gap', '12');
  await until(async () => (await shown('gap')) === 12, 'gap follows');
  assert.deepEqual(await flashes(), ['gap']);
  await page.waitForTimeout(950);

  // The user drags Size while the command sets Size and Gap: the user keeps Size, Gap follows the command.
  const slider = page.getByRole('slider', { name: 'Size', exact: true });
  const box = await slider.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.5, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, y, { steps: 5 });
  const held = await shown('size');
  assert.ok(held < 50, `the drag moved Size (now ${held})`);
  dialstudio('set', 'hero.size', '95', 'hero.gap', '20');
  await until(async () => (await shown('gap')) === 20, 'Gap follows the command during the drag');
  await page.waitForTimeout(300);
  assert.equal(await shown('size'), held, 'Size stays where the user holds it');
  assert.deepEqual(await flashes(), ['gap'], 'only the control that changed on the page flashed');
  await page.mouse.move(box.x + box.width * 0.25, y, { steps: 3 });
  await page.mouse.up();
  const released = await shown('size');
  await until(() => readFile('hero').values.size === released && readFile('hero').values.gap === 20, 'the file ends with the user\'s Size and the command\'s Gap');
  assert.equal(await shown('gap'), 20);

  // After the drag the command reaches Size again.
  dialstudio('set', 'hero.size', '33');
  await until(async () => (await shown('size')) === 33, 'Size follows the command after the drag');
  await page.waitForTimeout(400);

  // A drag that ends just before the command, its last value not yet written: the user's value is kept too.
  await page.mouse.move(box.x + box.width * 0.33, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, y, { steps: 4 });
  await page.mouse.up();
  const dropped = await shown('size');
  assert.ok(dropped > 60, `the second drag moved Size (now ${dropped})`);
  dialstudio('set', 'hero.gap', '5');
  await until(async () => (await shown('gap')) === 5, 'Gap follows the command right after the drag');
  await until(() => readFile('hero').values.size === dropped && readFile('hero').values.gap === 5, 'the file keeps the drag\'s last Size and the command\'s Gap');
  assert.equal(await shown('size'), dropped, 'the page keeps the drag\'s last Size');

  // The vanilla adapter: the same live update and flash.
  const vanilla = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  vanilla.on('pageerror', (error) => errors.push(error.message));
  await vanilla.goto(new URL('vanilla.html', base).href);
  await until(() => readFile('card').declared, 'the vanilla page wrote its Subject file');
  await vanilla.evaluate(() => {
    window.__flashes = [];
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.target.hasAttribute('data-dial-flash')) window.__flashes.push(record.target.getAttribute('data-dial-path'));
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-dial-flash'] });
  });
  const vanillaLoad = await vanilla.evaluate(() => window.__load);
  assert.equal(dialstudio('set', 'card.radius', '30'), 'card.radius 12 → 30\n');
  await until(async () => (await vanilla.locator('#radius').innerText()) === '30', 'the vanilla page follows the command');
  await until(() => vanilla.evaluate(() => window.__flashes.includes('radius')), 'the vanilla control flashed');
  assert.deepEqual(await vanilla.evaluate(() => [window.__load, window.__hmr]), [vanillaLoad, []], 'no reload and no hot update');
  assert.equal(await vanilla.getByRole('slider', { name: 'Radius', exact: true }).getAttribute('aria-valuenow'), '30');

  // The workbench: the controls are in the sidebar (the host page), the page in the stage; set reaches both.
  const bench = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  bench.on('pageerror', (error) => errors.push(error.message));
  await bench.goto(new URL('__dialstudio', base).href);
  const stage = bench.frameLocator('iframe');
  await stage.locator('#size').waitFor();
  await bench.locator('.dialkit-control[data-dial-panel="hero"][data-dial-path="gap"]').waitFor();
  await bench.evaluate(() => {
    window.__flashes = [];
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.target.hasAttribute('data-dial-flash')) window.__flashes.push(record.target.getAttribute('data-dial-path'));
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-dial-flash'] });
  });
  dialstudio('set', 'hero.gap', '17');
  await until(async () => (await stage.locator('#gap').innerText()) === '17', 'the page in the stage follows the command');
  await until(() => bench.evaluate(() => window.__flashes.includes('gap')), 'the sidebar control flashed');
  assert.equal(await bench.getByRole('slider', { name: 'Gap', exact: true }).getAttribute('aria-valuenow'), '17');

  assert.deepEqual(errors, [], 'no page errors');
  console.log(`Command line, live: set reaches the page in ${latency} ms with no reload or hot update, flashes the control, the user wins a drag, React, vanilla and the workbench passed`);
  await Promise.all([page.close(), vanilla.close(), bench.close()]);
  await checkWorkCommands({ browser, base, project, cli });

  // Each new Work imports ./config. Earlier extensions and direct files
  // can take precedence over a previously loaded file or directory index.
  const original = fs.readFileSync(path.join(root, 'scripts/fixtures/cli-live/main.js'), 'utf8');
  for (const [work, target, other] of [
    ['directory', 'config/index.js', 'config/index.mjs'],
    ['direct', 'config/index.js', 'config.js'],
    ['print', 'config.js', 'config.mjs'],
  ]) {
    await server.close();
    fs.mkdirSync(path.join(project, 'config'), { recursive: true });
    fs.writeFileSync(path.join(project, 'main.js'), "import { settings } from './config';\n" + original.replace(heroControls, 'settings'));
    fs.writeFileSync(path.join(project, target), heroConfig);
    listWorks(project, 'day', 'night', work);
    await server.restart();
    const view = await browser.newPage();
    await view.goto(new URL('__dialstudio?work=' + work, server.resolvedUrls.local[0]).href);
    await view.getByRole('slider', { name: 'Size', exact: true }).waitFor();
    await server.waitForRequestsIdle();
    const earlier = path.join(project, other);
    await checkRedirectedImport(view, project, work, {
      redirect: () => fs.writeFileSync(earlier, heroConfig),
      restore: () => fs.unlinkSync(earlier),
      target, other, reason: /config.*resolves differently/,
    });
    assert.equal(fs.existsSync(earlier), false);
  }
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
