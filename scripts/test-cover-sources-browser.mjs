// Real browser visits, built CLI edits and compositor pixels for sources
// outside a plain document's own file list.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createServer } from 'vite';
import { dialkit } from '../dist/vite/index.js';
import { startDevProxy } from '../dist/host/index.js';
import { dialstudio, heroFileText, until } from './lib/host-checks.mjs';

const { PNG } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle');
const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
for (const host of ['optimized', 'forwarded', 'worker']) await test(host, async t => {
  const project = fs.mkdtempSync(path.join(scratch, 'cover-input-'));
  let browser, vite, proxy;
  t.after(async () => {
    await browser?.close();
    await proxy?.close();
    await vite?.close();
    fs.rmSync(project, { recursive: true, force: true });
  });
  const file = name => path.join(project, name);
  const hero = id => file('dialstudio/works/' + id + '/hero.json');
  const works = ['one', 'two'].map(id => ({ id, title: id, url: '/' + id + '.html?print=1#top' }));
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/vanilla-host'), project, { recursive: true });
  fs.mkdirSync(file('vendor/dialstudio'), { recursive: true });
  for (const asset of ['browser.global.js', 'styles.css']) {
    fs.copyFileSync(path.join(root, 'dist/vanilla', asset), file('vendor/dialstudio/' + asset));
  }
  const ink = green => fs.writeFileSync(file('ink.js'), 'self.green = ' + green + ';');
  ink(72);
  fs.writeFileSync(file('painter.js'), 'importScripts("ink.js"); postMessage(self.green);');
  const script = host === 'worker' ? `<script>
    const painter = new Worker('painter.js');
    painter.onmessage = ({ data }) => { draw(data); painter.terminate(); };
    </script>` : `<script type="module">
    import { Children } from 'react';
    import './ink.js';
    draw(Children.only ? self.green : 0);
    </script>`;
  for (const { id } of works) {
    fs.mkdirSync(path.dirname(hero(id)), { recursive: true });
    fs.writeFileSync(hero(id), heroFileText({ size: 40, gap: 8 }));
    fs.writeFileSync(file(id + '.html'), fs.readFileSync(file('index.html'), 'utf8').replace('</body>', `
      <canvas style="position:fixed;inset:0;width:100%;height:100%"></canvas>
      <script>
        document.documentElement.setAttribute('data-dialstudio-loading', '');
        function draw(green) {
          const ctx = document.querySelector('canvas').getContext('2d');
          ctx.fillStyle = 'rgb(' + hero.values.size + ',' + green + ',92)';
          ctx.fillRect(0, 0, 300, 150);
          document.documentElement.removeAttribute('data-dialstudio-loading');
        }
      </script>
      ${id === 'one' ? script : '<script>draw(34)</script>'}
    </body>`));
  }
  fs.writeFileSync(file('dialstudio/studio.json'), JSON.stringify({ works }));
  if (host === 'worker') proxy = await startDevProxy({ root: project, serve: project });
  else {
    vite = await createServer({ root: project, configFile: false, logLevel: 'error',
      plugins: host === 'optimized' ? [dialkit()] : [],
      optimizeDeps: { include: ['react'] }, server: { host: '127.0.0.1', port: 0 } });
    await vite.listen();
    if (host === 'forwarded') proxy = await startDevProxy({ root: project, target: { port: vite.httpServer.address().port } });
  }
  const address = proxy?.workbench ?? vite.resolvedUrls.local[0] + '__dialstudio';
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  const errors = [], visits = [], dependencies = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', req => {
    if (req.url().includes('/.vite/deps/') || req.url().endsWith('/ink.js')) dependencies.push(req.url());
  });
  page.on('framenavigated', frame => {
    if (frame.parentFrame() === page.mainFrame() && frame.url().startsWith('http')) visits.push(new URL(frame.url()).pathname);
  });
  async function check(label, expected, red, green, back = false) {
    visits.length = 0;
    if (back) {
      const first = page.locator('[data-work="one"] img');
      const old = await first.getAttribute('src');
      await page.keyboard.press('Escape');
      await until(async () => await first.getAttribute('src') !== old, 'replace the earlier Cover');
    } else await page.goto(address);
    await until(() => page.locator('button[data-work] img').evaluateAll(nodes =>
      nodes.filter(i => i.naturalWidth && !i.hidden).length === 2), label);
    for (const { id } of works) {
      const { data, width, height } = PNG.sync.read(await page.locator('[data-work="' + id + '"] img').screenshot());
      const p = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
      const rgb = id === 'one' ? [red, green, 92] : [40, 34, 92];
      console.log(host, label, id, [...data.subarray(p, p + 3)], visits);
      assert.ok(rgb.every((v, i) => Math.abs(data[p + i] - v) < 5), label + ' shows current pixels of ' + id);
    }
    assert.deepEqual(visits.sort(), expected);
    assert.deepEqual(errors, []);
  }
  await check('cold', ['/one.html', '/two.html'], 40, 72);
  assert.ok(dependencies.some(url => host === 'worker' ? url.endsWith('/ink.js') : url.includes('/.vite/deps/')));
  if (host !== 'worker') await check('warm', [], 40, 72);
  if (vite) {
    await page.locator('[data-work="one"]').click();
    const canvas = page.frameLocator('iframe.dialstudio-stage').locator('canvas');
    const shown = green => until(async () => {
      const { data, width, height } = PNG.sync.read(await canvas.screenshot({ timeout: 1000 }));
      const p = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
      return data[p + 1] === green;
    }, 'the live stage shows green ' + green);
    await shown(72);
    ink(164);
    await shown(164);
  } else ink(164);
  await check('import changed', ['/one.html'], 40, 164, !!vite);
  dialstudio(path.join(root, 'dist/writer/cli.js'), project, 'set', 'hero.size', '84', '--work', 'one');
  assert.equal(JSON.parse(fs.readFileSync(hero('one'))).values.size, 84);
  await check('CLI edit', ['/one.html'], 84, 164);
  if (host !== 'worker') await check('edited warm', [], 84, 164);
});
