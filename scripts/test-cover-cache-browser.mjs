// Native host, scratch copies of the vanilla site and real Chrome storage.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startDevProxy } from '../dist/host/index.js';
import { until } from './lib/host-checks.mjs';

const { PNG } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle');
const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'cover-cache-'));
const profile = fs.mkdtempSync(path.join(scratch, 'blocked-storage-'));
const manifest = path.join(project, 'dialstudio/studio.json');
const works = [
  { id: 'first', title: 'First', url: '/index.html?ink#one', aspect: '1:1' },
  { id: 'second', title: 'Second', url: '/index.html?ink#one', aspect: '1:1' },
  { id: 'third', title: 'Third', url: '/other.html', aspect: '1:1' },
];
const write = entries => fs.writeFileSync(manifest, JSON.stringify({ works: entries }));
let browser, server, denied;
try {
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/vanilla-host'), project, { recursive: true });
  const vendor = path.join(project, 'vendor/mallestudio');
  fs.mkdirSync(vendor, { recursive: true });
  for (const file of ['browser.global.js', 'styles.css']) fs.copyFileSync(path.join(root, 'dist/vanilla', file), path.join(vendor, file));
  fs.mkdirSync(path.dirname(manifest));
  const html = path.join(project, 'index.html');
  fs.copyFileSync(html, path.join(project, 'other.html'));
  fs.mkdirSync(path.join(project, 'assets'));
  fs.appendFileSync(html, '<link rel="stylesheet" href="assets/ink.css">');
  fs.writeFileSync(path.join(project, 'assets/ink.css'), 'body { background: url("./ink.svg") center / cover }');
  const ink = path.join(project, 'assets/ink.svg');
  function color(fill) {
    fs.writeFileSync(ink, `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="${fill}"/></svg>`);
  }
  color('#224466');
  write(works);
  server = await startDevProxy({ root: project, serve: project });
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const viewport = { width: 1200, height: 800 };
  let page = await browser.newPage({ viewport });
  const errors = [], visits = [];
  function observe(tab) {
    tab.on('pageerror', e => errors.push(e.message));
    tab.on('framenavigated', frame => {
      if (frame.parentFrame() === tab.mainFrame() && frame.url().startsWith('http')) visits.push(frame.url().slice(server.origin.length));
    });
  }
  observe(page);
  async function compare(label, expected, rgb, count = 3) {
    visits.length = 0;
    await page.goto(server.workbench);
    const images = page.locator('button[data-work] img');
    await until(async () => await images.evaluateAll(nodes => nodes.filter(i => i.naturalWidth && !i.hidden).length) === count, label);
    assert.deepEqual(visits.sort(), [...expected].sort(), label);
    for (const id of ['first', 'second'].slice(0, count)) {
      const { data, width, height } = PNG.sync.read(await page.locator('[data-work="' + id + '"] img').screenshot());
      const p = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
      assert.ok(rgb.every((v, i) => Math.abs(data[p + i] - v) < 5), label + ' current artwork for ' + id);
    }
    console.log(label, visits.length, 'page loads');
  }
  const all = works.map(w => w.url);
  const blue = [34, 68, 102], red = [153, 34, 68];
  await compare('cold', all, blue);
  await compare('warm', [], blue);
  const previous = fs.statSync(ink);
  color('#992244');
  fs.utimesSync(ink, previous.atime, previous.mtime);
  await compare('shared CSS image with restored time', [works[0].url, works[1].url], red);
  await compare('updated image reused', [], red);
  works[0].url = '/index.html?ink#two';
  write(works);
  await compare('changed fragment', [works[0].url], red);
  works[1].url = '/index.html?new#one';
  works[0].aspect = '4:3';
  write(works);
  await compare('changed query and aspect', [works[0].url, works[1].url], red);
  assert.deepEqual(await page.locator('[data-work="first"] img').evaluate(i => [i.naturalWidth, i.naturalHeight]), [768, 576]);
  write(works.slice(0, 2));
  await compare('withdrawn', [], red, 2);
  write(works);
  await compare('restored', [works[2].url], red);

  // Supplementary fault injection on the actual persisted record. Keep
  // the stored revision intact so a check of just the key would fail.
  await page.evaluate(async () => {
    const [database] = await indexedDB.databases();
    await new Promise((resolve, reject) => {
      const request = indexedDB.open(database.name);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction(db.objectStoreNames[0], 'readwrite');
        const cursor = tx.objectStore(db.objectStoreNames[0]).openCursor();
        cursor.onsuccess = () => {
          const record = cursor.result;
          if (record.value.id === 'second') record.update({ ...record.value, src: 'data:image/jpeg;base64,AAAA' });
          else record.continue();
        };
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => reject(tx.error);
      };
    });
  });
  await compare('corrupt JPEG', [works[1].url], red);
  await compare('repaired cache', [], red);
  assert.deepEqual(fs.readdirSync(path.dirname(manifest)), ['studio.json']);
  write([]);
  await page.goto(server.workbench);
  await page.getByRole('slider', { name: 'Size', exact: true }).waitFor();
  write(works);
  await compare('restored after an empty manifest', works.map(work => work.url), red);
  // A host can serve the artwork but reject a validation request. Chrome
  // must still render the page and must not trust an unverifiable picture.
  await page.route('**/ink.svg', route => route.request().method() === 'HEAD' ? route.abort() : route.continue());
  await compare('source check unavailable', [works[0].url, works[1].url], red);
  await page.unroute('**/ink.svg');

  const origin = server.origin;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'indexeddb' });
  await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 4096 });
  const pages = works.map(work => work.url);
  await compare('quota exhausted', pages, red);
  await compare('quota still exhausted', pages, red);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin });
  await compare('quota restored', pages, red);
  await compare('storage reused', [], red);
  await page.close();

  // Chrome's profile-level cookie denial also denies IndexedDB. Confirm
  // the browser really refused access, then check pixels on both loads.
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default/Preferences'), JSON.stringify({
    profile: { default_content_setting_values: { cookies: 2 } },
  }));
  denied = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true, viewport });
  page = denied.pages()[0];
  observe(page);
  await compare('storage disabled', pages, red);
  assert.equal(await page.evaluate(async () => {
    try { await indexedDB.databases(); return false; } catch { return true; }
  }), true);
  await compare('storage remains disabled', pages, red);
  assert.deepEqual(errors, []);
} finally {
  await denied?.close();
  await browser?.close();
  await server?.close();
  fs.rmSync(project, { recursive: true, force: true });
  fs.rmSync(profile, { recursive: true, force: true });
}
