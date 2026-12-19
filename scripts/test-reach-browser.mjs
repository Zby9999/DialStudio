// Run after npm run build. The reach check of issue #32 (scripts/lib/reach.mjs, run on a project by
// scripts/check-reach.mjs), on a Vite + React page (scripts/fixtures/reach) in the workbench: a Subject with a full
// Section of 12 controls and one control in no Section, and a Subject whose Section starts collapsed. In a laptop's
// window every control is drawn after at most two clicks and no Section scrolls; in a window too short for the full
// Section, the check says so. DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { checkReach } from './lib/reach.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'reach-'));
fs.cpSync(path.join(root, 'scripts/fixtures/reach'), project, { recursive: true });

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
let passed = 0;
try {
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${origin}/__dialstudio`);
    const result = await checkReach(page);
    assert.deepEqual(result.problems, [], 'nothing out of reach in a laptop window');
    assert.deepEqual(result.subjects.map((s) => [s.label, s.controls, s.sections.map((x) => [x.label, x.controls])]), [
      ['Grid', 13, [['尺寸', 12]]],
      ['Lamp', 2, [['灯光', 2]]],
    ], 'every control is counted: in its Section, or in none');
    assert.equal(result.clicks, 2, "Lamp's collapsed Section takes the second click");
    await page.close();
    passed++;
    console.log('  ✓ every control drawn after at most two clicks, no Section taller than the sidebar');
  }
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 260 } });
    await page.goto(`${origin}/__dialstudio`);
    const result = await checkReach(page);
    assert.ok(result.problems.some((p) => /^Grid › 尺寸: \d+px tall, more than the 260px the sidebar shows, so it scrolls$/.test(p)), result.problems.join('\n'));
    await page.close();
    passed++;
    console.log('  ✓ a Section taller than the sidebar is reported');
  }
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
console.log(`${passed} reach tests passed`);
