// Run after npm run build. After `mallestudio migrate --write` (#99, #121) on scripts/fixtures/migrate-cases, the pages
// it changed open and draw every control: a React page (Vite) whose values are handed on whole (kept in DialKit's
// shape) and read under another name and taken apart (followed to the new keys), and a page without a bundler that
// loaded a DialKit build kept in the project (now Dialstudio's). Headless. DIALKIT_PLAYWRIGHT may point to an
// existing Playwright installation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { checkReach } from './lib/reach.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'migrate-cases-'));
fs.cpSync(path.join(root, 'scripts/fixtures/migrate-cases'), project, { recursive: true });

const migrate = (...args) => spawnSync(process.execPath, [cli, 'migrate', 'dialkit-export.json', ...args], { cwd: project, encoding: 'utf8' });
migrate();
const planFile = path.join(project, 'dialstudio/migrate-plan.json');
const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
const keys = {
  lens: { '外形.圆角': 'radius', 透明: 'clear' },
  pen: { '笔触.粗细': 'width', '笔触.颜色': 'color', 虚线: 'dashed' },
  grid: { '间距.横向': 'gapX', '间距.纵向': 'gapY' },
  desk: { '光.亮度': 'brightness', '光.颜色': 'color' },
};
for (const [id, map] of Object.entries(keys)) for (const [from, key] of Object.entries(map)) plan.panels[id].controls[from].key = key;
fs.writeFileSync(planFile, JSON.stringify(plan, null, 2));
const written = migrate('--write');
assert.equal(written.status, 0, written.stdout + written.stderr);

const dist = (entry) => path.join(root, 'dist', entry);
const server = await createServer({
  root: project,
  configFile: path.join(project, 'vite.config.mjs'),
  logLevel: 'warn',
  clearScreen: false,
  server: { host: '127.0.0.1', port: 0, strictPort: false },
  plugins: [dialkit()],
  resolve: {
    alias: [
      { find: /^mallestudio\/styles\.css$/, replacement: dist('styles.css') },
      { find: /^mallestudio$/, replacement: dist('index.js') },
    ],
  },
});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');

const browser = await chromium.launch({ channel: 'chrome', headless: true });
let passed = 0;
/** Open a stage page on its own: no error, and what `check` reads from it. */
async function stage(url, check) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error' && !/^Failed to load resource/.test(message.text())) errors.push(message.text()); });
  page.on('response', (response) => { if (response.status() >= 400 && !/favicon/.test(response.url())) errors.push(`${response.status()} ${response.url()}`); });
  await page.goto(url);
  const result = await check(page);
  assert.deepEqual(errors, [], `no error on ${url}`);
  await page.close();
  return result;
}
async function workbench(pagePath) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${origin}/__dialstudio${pagePath ? `?page=${encodeURIComponent(pagePath)}` : ''}`);
  const result = await checkReach(page);
  await page.close();
  return result;
}
try {
  {
    const drawn = await stage(`${origin}/`, async (page) => {
      await page.waitForSelector('[data-glass]', { state: 'attached' });
      await page.waitForSelector('[data-pen] path', { state: 'attached' });
      return {
        radius: await page.$eval('[data-glass]', (el) => el.style.borderRadius),
        width: await page.$eval('[data-pen] path', (el) => el.getAttribute('stroke-width')),
      };
    });
    assert.deepEqual(drawn, { radius: '20px', width: '2' }, 'the lens reads its tuned radius in the shape it had, the pen its width by the new key');
    const result = await workbench(null);
    assert.deepEqual(result.problems, [], 'every control in reach');
    assert.deepEqual(result.subjects.map((s) => [s.label, s.controls]), [['Lens', 2], ['Pen', 3]]);
    passed++;
    console.log('  ✓ the React page opens, reads its values, and the workbench draws every control');
  }
  {
    const opacity = await stage(`${origin}/bench/`, async (page) => {
      await page.waitForFunction(() => document.getElementById('lamp').style.opacity !== '');
      return page.$eval('#lamp', (el) => el.style.opacity);
    });
    assert.equal(opacity, '0.5', 'the page draws with its values, read by the new keys');
    const result = await workbench('/bench/');
    assert.deepEqual(result.problems, [], 'every control in reach');
    assert.deepEqual(result.subjects.map((s) => [s.label, s.controls]), [[null, 2]], 'Desk, the only Subject, shown without a Subject bar');
    passed++;
    console.log("  ✓ the page that loaded a DialKit build opens on Dialstudio's, and the workbench draws every control");
  }
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
console.log(`${passed} migrate case browser tests passed`);
