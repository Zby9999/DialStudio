// User-facing host contract. Operate only the workbench's own controls.
// Separate protocol tests in test-studio-hosts-browser cover arbitrary frames.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { dialkit } from '../dist/vite/index.js';
import { startDevProxy } from '../dist/host/index.js';
import { dialstudio, heroFileText, until } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, {recursive: true});
const project = fs.mkdtempSync(path.join(scratch, 'named-bench-'));
const manifest = path.join(project, 'dialstudio/studio.json');
const file = id => path.join(project, 'dialstudio/works', id, 'hero.json');
const size = id => JSON.parse(fs.readFileSync(file(id), 'utf8')).values.size;
const scene = '/scene.html?mode=live#sample';
const list = (...ids) => fs.writeFileSync(manifest, JSON.stringify({
  works: ids.map(id => ({ id, title: id, url: scene })),
}));
const errors = [];
let browser, proxy, vite;

async function open(origin, id) {
  const page = await browser.newPage({viewport: {width: 1280, height: 820}});
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + '/__dialstudio?work=' + id);
  const stage = page.frameLocator('iframe[data-dialstudio-stage]');
  const slider = page.getByRole('slider', {name: 'Size', exact: true});
  const shown = async () => Number(await stage.locator('output').innerText());
  async function reaches(n) {
    await until(async () => await shown() === n && Number(await slider.getAttribute('aria-valuenow')) === n,
      id + ' renders ' + n + ' on the page and in the sidebar');
  }
  async function drag(fraction) {
    const start = Number(await slider.getAttribute('aria-valuenow'));
    const box = await slider.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * start / 100, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * fraction, y, {steps: 9});
    await page.mouse.up();
    const value = Number(await slider.getAttribute('aria-valuenow'));
    assert.ok(Math.abs(value - start) > 8);
    await reaches(value);
    return value;
  }
  return {page, stage, slider, reaches, drag};
}

try {
  fs.copyFileSync(path.join(root, 'dist/vanilla/browser.global.js'), path.join(project, 'vendor.js'));
  fs.writeFileSync(path.join(project, 'scene.html'), `<!doctype html><html><head></head><body>
    <output></output><div id="sample" style="height:80px;background:navy"></div>
    <script src="/vendor.js"></script><script>
      const hero = DialKit.createDialKit('Hero', {size: [40, 0, 100, 1], gap: [8, 0, 32, 1]}, {id: 'hero'});
      const output = document.querySelector('output');
      output.dataset.first = hero.values.size;
      function render() {
        output.value = hero.values.size;
        document.querySelector('#sample').style.width = hero.values.size + '%';
      }
      hero.subscribe(render);
      render();
    </script></body></html>`);
  for (const [id, n] of [['one', 20], ['two', 30], ['default', 10]]) {
    fs.mkdirSync(path.dirname(file(id)), {recursive: true});
    fs.writeFileSync(file(id), heroFileText({size: n, gap: 8}));
  }
  list('one', 'two', 'default');
  vite = await createServer({root: project, configFile: false, logLevel:'error',
    plugins: [dialkit()], server: {host: '127.0.0.1', port: 0}});
  await vite.listen();
  proxy = await startDevProxy({root: project, serve: project});
  browser = await chromium.launch({channel: 'chrome', headless: true});
  const origin = vite.resolvedUrls.local[0].slice(0, -1);
  const invalid = await open(origin, 'missing');
  await invalid.page.getByRole('alert').waitFor();
  assert.equal(await invalid.page.locator('iframe[data-dialstudio-stage]').count(), 0);
  await invalid.page.close();
  fs.unlinkSync(manifest);
  const waiting = await open(proxy.origin, 'two');
  await waiting.page.getByRole('alert').waitFor();
  assert.equal(await waiting.slider.count(), 0);
  list('one', 'two', 'default');
  await waiting.reaches(30);
  await waiting.page.close();
  const a = await open(origin, 'one');
  const b = await open(proxy.origin, 'two');
  const peer = await open(proxy.origin, 'one');
  for (const [view, n] of [[a, 20], [b, 30], [peer, 20]]) {
    assert.equal(await view.stage.locator('output').getAttribute('data-first'), String(n));
    assert.equal(await view.page.locator('iframe[data-dialstudio-stage]').getAttribute('src'), scene);
    await view.reaches(n);
  }
  const dragged = await a.drag(0.74);
  await peer.reaches(dragged);
  assert.equal(size('one'), dragged);
  await b.reaches(30);
  assert.equal(size('default'), 10);
  await a.page.keyboard.press('ControlOrMeta+z');
  await peer.reaches(20);
  await a.page.keyboard.press('ControlOrMeta+Shift+z');
  await peer.reaches(dragged);
  await a.page.reload();
  await a.reaches(dragged);
  await a.page.close();
  await peer.page.close();
  const dir = path.dirname(file('two'));
  const guard = fs.mkdtempSync(path.join(dir, '.dialstudio-publish-' + process.pid + '-'));
  await b.drag(0.85);
  await until(() => fs.readdirSync(dir).some(f => f.endsWith('.tmp')), 'a real drag reached staging');
  list('one', 'default');
  fs.rmdirSync(guard);
  await until(() => !fs.readdirSync(dir).some(f => f.endsWith('.tmp')), 'the queued write finished');
  assert.equal(size('two'), 30, 'the withdrawn Work refused a queued drag');
  await b.page.close();
  const tuned = fs.readFileSync(file('one'));
  fs.writeFileSync(file('one'), '{"values":');
  const retry = await open(proxy.origin, 'one');
  await retry.stage.getByRole('alertdialog').waitFor();
  assert.equal(await retry.slider.count(), 0);
  await retry.page.getByRole('button', {name:'Collapse sidebar'}).click();
  await retry.page.getByRole('button', {name:'Expand sidebar'}).click();
  fs.writeFileSync(file('one'), tuned);
  await retry.reaches(dragged);
  const after = await retry.drag(0.36);
  await until(() => size('one') === after, 'the recovered page can persist real edits');
  await retry.page.close();

  const named = await open(proxy.origin, 'default');
  await named.reaches(10);
  fs.unlinkSync(manifest);
  for (const n of [15, 24]) dialstudio(cli, project, 'set', 'hero.size', String(n));
  await named.page.waitForTimeout(300);
  await named.reaches(10);
  list('one', 'default');
  await named.reaches(24);
  for (const [key, value] of [['z', 15], ['z', 10], ['Shift+z', 15], ['Shift+z', 24]]) {
    await named.page.keyboard.press('ControlOrMeta+' + key);
    await named.reaches(value);
    await until(() => size('default') === value, 'each CLI step survives in history and on disk');
  }
  assert.equal(size('one'), after);
  assert.equal(size('two'), 30);
  assert.deepEqual(errors, []);
  console.log('Real workbenches mount named classic pages, isolate drags and replay separate CLI steps after recovery');
} finally {
  await browser?.close();
  await proxy?.close();
  await vite?.close();
  fs.rmSync(project, {recursive:true, force:true});
}
