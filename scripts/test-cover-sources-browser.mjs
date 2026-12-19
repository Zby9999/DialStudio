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
for (const host of ['optimized', 'forwarded', 'worker', 'vite-style', 'proxy-style']) await test(host, async t => {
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
  fs.mkdirSync(file('vendor/mallestudio'), { recursive: true });
  for (const asset of ['browser.global.js', 'styles.css']) {
    fs.copyFileSync(path.join(root, 'dist/vanilla', asset), file('vendor/mallestudio/' + asset));
  }
  const ink = green => fs.writeFileSync(file('ink.js'), 'self.green = ' + green + ';');
  ink(72);
  fs.writeFileSync(file('painter.js'), 'importScripts("ink.js"); postMessage(self.green);');
  fs.mkdirSync(file('layers'));
  fs.writeFileSync(file('layers.js'), "export const layers = Object.keys(import.meta.glob('./layers/*.js')).length;");
  const style = host.endsWith('-style');
  const paint = green => fs.writeFileSync(file('palette.css'), 'body { background: rgb(40,' + green + ',92); }');
  if (style) {
    paint(72);
    fs.writeFileSync(file('entry.js'), "import './palette.css';");
  }
  const script = host === 'worker' ? `<script>
    const painter = new Worker('painter.js');
    painter.onmessage = ({ data }) => { draw(data); painter.terminate(); };
    </script>` : `<script type="module">
    import { createElement } from 'react';
    import { createRoot } from 'react-dom/client';
    import { layers } from './layers.js';
    import './ink.js';
    const mount = document.createElement('main');
    document.querySelector('canvas').replaceWith(mount);
    createRoot(mount).render(createElement('canvas', {
      style: { position: 'fixed', inset: 0, width: '100%', height: '100%' },
      ref: node => { if (node) draw(self.green + 48 * layers); },
    }));
    </script>`;
  for (const { id } of works) {
    fs.mkdirSync(path.dirname(hero(id)), { recursive: true });
    fs.writeFileSync(hero(id), heroFileText({ size: 40, gap: 8 }));
    const html = fs.readFileSync(file('index.html'), 'utf8');
    if (style && id === 'one') {
      fs.writeFileSync(file('one.html'), html.replace('</head>', '<script type="module" src="/entry.js"></script></head>'));
      continue;
    }
    fs.writeFileSync(file(id + '.html'), html.replace('</body>', `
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
    const forwarded = host === 'forwarded' || host === 'proxy-style';
    vite = await createServer({ root: project, configFile: false, logLevel: 'error',
      plugins: forwarded ? [] : [dialkit()],
      optimizeDeps: style ? { entries: ['one.html', 'two.html'] } : { include: ['react', 'react-dom/client'] },
      server: { host: '127.0.0.1', port: 0, hmr: host !== 'proxy-style' } });
    await vite.listen();
    if (forwarded) proxy = await startDevProxy({ root: project, target: { port: vite.httpServer.address().port } });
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
  async function check(label, expected, red, green, { back, duringDraw } = {}) {
    visits.length = 0;
    if (back) {
      const first = page.locator('[data-work="one"] img');
      const old = await first.getAttribute('src');
      await page.keyboard.press('Escape');
      await until(async () => await first.getAttribute('src') !== old, 'replace the earlier Cover');
    } else {
      const imported = duringDraw && page.waitForRequest(req => req.url().endsWith('/ink.js'));
      if (style && label !== 'cold') await page.reload();
      else await page.goto(address);
      if (imported) {
        await imported;
        duringDraw();
      }
    }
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
  if (style) {
    await check('warm', [], 40, 72);
    for (const green of [134, 31, 167, 211, 57, 109]) {
      paint(green);
      await check('immediate CSS reload', ['/one.html'], 40, green);
    }
    await check('unchanged CSS', [], 40, 109);
    return;
  }
  assert.ok(dependencies.some(url => host === 'worker' ? url.endsWith('/ink.js') : url.includes('/.vite/deps/')));
  if (host !== 'worker') await check('warm', [], 40, 72);
  async function changeArtwork(before, after, change) {
    await page.locator('[data-work="one"]').click();
    const canvas = page.frameLocator('iframe.dialstudio-stage').locator('canvas');
    const shown = green => until(async () => {
      const { data, width, height } = PNG.sync.read(await canvas.screenshot({ timeout: 1000 }));
      const p = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
      return data[p + 1] === green;
    }, 'the live stage shows green ' + green);
    await shown(before);
    change();
    await shown(after);
  }
  if (vite) await changeArtwork(72, 164, () => ink(164));
  else ink(164);
  await check('import changed', ['/one.html'], 40, 164, { back: !!vite });
  function setSize(size) {
    dialstudio(path.join(root, 'dist/writer/cli.js'), project, 'set', 'hero.size', String(size), '--work', 'one');
    assert.equal(JSON.parse(fs.readFileSync(hero('one'))).values.size, size);
  }
  setSize(84);
  await check('CLI edit', ['/one.html'], 84, 164);
  if (host !== 'worker') await check('edited warm', [], 84, 164);
  else {
    // Change the Subject after the worker has imported its palette, but
    // before the first drawing completes. No navigation after the edit.
    fs.writeFileSync(file('painter.js'), 'importScripts("ink.js"); setTimeout(() => postMessage(self.green), 800);');
    await check('CLI during worker draw', ['/one.html', '/one.html'], 12, 164, { duringDraw: () => setSize(12) });
  }
  if (host === 'optimized') {
    await changeArtwork(164, 212, () => fs.writeFileSync(file('layers/extra.js'), 'export default 1;'));
    await check('new glob match', ['/one.html'], 84, 212, { back: true });
    await check('new glob warm', [], 84, 212);
  }
});
