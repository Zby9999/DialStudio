// The same page, same Subject and same project on two real hosts. Only the
// enclosing frame tells the page which Work it is tuning or capturing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { dialkit } from '../dist/vite/index.js';
import { startDevProxy } from '../dist/host/index.js';
import { heroFileText, until } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'studio-hosts-'));
const manifest = path.join(project, 'dialstudio/studio.json');
const file = work => path.join(project, 'dialstudio/works', work, 'hero.json');
const read = work => JSON.parse(fs.readFileSync(file(work), 'utf8')).values.size;
const write = (work, size) => {
  fs.mkdirSync(path.dirname(file(work)), { recursive: true });
  fs.writeFileSync(file(work), heroFileText({ size, gap: 8 }));
};
const url = '/scene.html?palette=a#fold';
const studio = { works: [{ id: 'one', title: 'Fold', url, aspect: '16:10' }, { id: 'two', title: 'Fold II', url }] };
const errors = [];
let vite, proxy, browser;
try {
  fs.copyFileSync(path.join(root, 'dist/vanilla/browser.global.js'), path.join(project, 'vendor.js'));
  fs.writeFileSync(path.join(project, 'index.html'), '<!doctype html><head></head><body></body>');
  fs.writeFileSync(path.join(project, 'scene.html'), `<!doctype html><head></head><body>
    <script defer src="./vendor.js"></script>
    <script>
      window.addEventListener('DOMContentLoaded', () => {
        window.hero = DialKit.createDialKit('Hero', {size: [40, 0, 100, 1], gap: [8, 0, 32, 1]}, {id: 'hero'});
        window.first = hero.values.size;
        if (window.frameElement.hasAttribute('data-dialstudio-preview')) {
          DialKit.createDialKit('Capture', { size: [20, 0, 100, 1] }, { id: 'capture' });
        }
      });
    </script></body>`);
  // A parser-blocking site registers the Subject before Vite's module
  // scripts run. The initial values and the live bridge must both be ready.
  fs.writeFileSync(path.join(project, 'classic.html'), `<!doctype html><head></head><body>
    <script src="./vendor.js"></script>
    <script>
      window.hero = DialKit.createDialKit('Hero', {size: [40, 0, 100, 1], gap: [8, 0, 32, 1]}, {id: 'hero'});
      window.first = hero.values.size;
    </script></body>`);
  write('default', 10);
  write('one', 20);
  write('two', 30);
  vite = await createServer({
    root: project, base: '/studio/', configFile: false, logLevel: 'error', plugins: [dialkit()],
    server: { host: '127.0.0.1', port: 0 },
  });
  await vite.listen();
  proxy = await startDevProxy({ root: project, serve: project });
  const hosts = [vite.resolvedUrls.local[0], proxy.origin + '/'];
  const check = async (expected, status = 200) => {
    for (const host of hosts) {
      const res = await fetch(host + '__dialstudio/studio.json');
      assert.equal(res.status, status, host);
      assert.match(res.headers.get('cache-control'), /no-store/);
      const json = await res.json();
      if (expected) assert.deepEqual(json, expected);
      else assert.match(json.error, /studio\.json/);
    }
  };
  await check({ works: [] });
  fs.writeFileSync(manifest, '{');
  await check(null, 500);
  fs.writeFileSync(manifest, JSON.stringify(studio));
  await check(studio);

  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const classic = await browser.newPage();
  classic.on('pageerror', error => errors.push(error.message));
  await classic.goto(hosts[0]);
  await classic.evaluate(() => {
    for (const work of ['one', 'two', 'preview', 'legacy']) {
      const frame = document.createElement('iframe');
      frame.name = work;
      if (work !== 'legacy') frame.dataset.dialstudioWork = work === 'preview' ? 'one' : work;
      if (work === 'preview') frame.dataset.dialstudioPreview = '';
      frame.src = './classic.html';
      document.body.append(frame);
    }
  });
  await classic.waitForFunction(() => Array.from(window.frames).every(frame => frame.hero));
  assert.deepEqual(await classic.evaluate(() => Array.from(window.frames, frame => frame.first)), [20, 30, 20, 10]);
  await classic.frame({name: 'one'}).evaluate(() => hero.setValue('size', 29));
  await until(() => read('one') === 29, 'the early bridge attaches to the Vite socket');
  assert.equal(read('default'), 10);
  assert.equal(await classic.frame({name: 'preview'}).evaluate(() => !!window[Symbol.for('dialkit.sourceWriter')]), false);
  await classic.close();
  write('one', 20);
  const pages = [];
  for (const host of hosts) {
    const page = await browser.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (!['eventsource', 'fetch'].includes(request.resourceType())) return;
      if (['preview', 'unknown'].includes(request.frame().name())) errors.push('read-only frame contacted ' + request.url());
    });
    await page.goto(host);
    await page.evaluate(src => {
      for (const [name, work] of Object.entries({ one: 'one', two: 'two', legacy: null, unknown: 'absent', preview: 'one' })) {
        const frame = document.createElement('iframe');
        frame.name = name;
        if (work !== null) frame.setAttribute('data-dialstudio-work', work);
        if (name === 'preview') frame.setAttribute('data-dialstudio-preview', '');
        frame.src = src;
        document.body.append(frame);
      }
    }, host + url.slice(1));
    await page.waitForFunction(() => Array.from(window.frames).every(frame => frame.hero), null, { timeout: 10000 });
    for (const [name, initial] of Object.entries({ one: 20, two: 30, legacy: 10, unknown: 40, preview: 20 })) {
      const frame = page.frame({ name });
      assert.equal(frame.url(), host + url.slice(1));
      assert.equal(await frame.evaluate(() => window.first), initial, name + ' first render');
      if (name === 'preview' || name === 'unknown') {
        assert.equal(await frame.evaluate(() => !!window[Symbol.for('dialkit.sourceWriter')]), false);
        await frame.evaluate(() => hero.setValue('size', 91));
      }
    }
    pages.push(page);
  }
  const expect = async (work, size) => {
    for (const page of pages) await page.frame({ name: work }).waitForFunction(n => hero.values.size === n, size, { timeout: 5000 });
  };
  for (const [index, work, value] of [[0, 'one', 41], [1, 'two', 52], [1, 'legacy', 63]]) {
    await pages[index].frame({ name: work }).evaluate(n => hero.setValue('size', n), value);
    await until(() => read(work === 'legacy' ? 'default' : work) === value, work + ' writes to its own directory');
    await expect(work, value);
  }
  write('one', 73);
  await expect('one', 73);
  await expect('two', 52);
  await expect('legacy', 63);
  await expect('preview', 91);
  await expect('unknown', 91);
  assert.equal(fs.existsSync(file('absent')), false);
  assert.equal(fs.existsSync(path.join(project, 'dialstudio/works/one/capture.json')), false, 'capture registration cannot write');
  // Change the attribute before navigating. A pending drag must flush into
  // the original Work, even though the new page has exactly the same URL.
  for (const [i, page] of pages.entries()) {
    const value = 84 + i;
    await page.evaluate(n => {
      const frame = document.querySelector('iframe[name=two]');
      frame.contentWindow.hero.setValue('size', n);
      frame.setAttribute('data-dialstudio-work', 'one');
      frame.contentWindow.location.reload();
    }, value);
    await until(() => read('two') === value, 'the old page flushes to two');
    await page.frame({ name: 'two' }).waitForFunction(() => window.first === 73);
    assert.equal(read('one'), 73);
  }
  fs.unlinkSync(file('one'));
  for (const page of pages) {
    await page.frame({ name: 'one' }).waitForFunction(() => window[Symbol.for('dialstudio.subjectFiles')].read('hero') === null);
  }
  assert.equal(read('two'), 85);
  assert.equal(read('default'), 63);
  // A named Work never borrows an implicit default on a failed first read.
  // Use the real proxy, drop two reads and let the server recover.
  const recovery = await browser.newPage();
  await recovery.goto(hosts[1]);
  let failing = true;
  await recovery.route('**/__dialstudio/subjects/two', route =>
    failing ? route.fulfill({ status: 503 }) : route.continue());
  await recovery.evaluate(() => {
    const stage = document.createElement('iframe');
    stage.name = 'retry';
    stage.dataset.dialstudioWork = 'two';
    stage.src = './scene.html';
    document.body.append(stage);
  });
  const alert = recovery.frameLocator('iframe[name=retry]').getByRole('alertdialog');
  await alert.waitFor({ timeout: 5000 });
  assert.equal(await recovery.locator('iframe[name=retry]').getAttribute('data-dialstudio-snapshot'), 'retrying');
  await recovery.waitForFunction(() => window.frames.retry?.hero);
  await recovery.frame({ name: 'retry' }).evaluate(() => hero.setValue('size', 72));
  await recovery.waitForTimeout(300);
  assert.equal(read('two'), 85, 'a failed registration cannot write its defaults');
  failing = false;
  await recovery.waitForFunction(() => window.frames.retry?.first === 85);
  await alert.waitFor({ state: 'detached' });
  assert.equal(await recovery.locator('iframe[name=retry]').getAttribute('data-dialstudio-snapshot'), null);
  await recovery.frame({ name: 'retry' }).evaluate(() => hero.setValue('size', 71));
  await until(() => read('two') === 71, 'the recovered Work can write again');
  await recovery.close();
  for (const host of hosts) {
    assert.equal((await fetch(host + '__dialstudio/subjects/default')).status, 404,
      'an explicit default must be declared in the manifest');
  }
  // Even a previously active Work must be authorised afresh after a manifest edit.
  fs.writeFileSync(manifest, JSON.stringify({ works: [studio.works[0]] }));
  for (const host of hosts) {
    const response = await fetch(host + '__dialstudio/subjects/two');
    assert.equal(response.status, 404);
  }
  // Large Studios can visit many Works in one process. A Work needs its
  // own ordered messages, but it should not register a process exit listener.
  const exits = process.listenerCount('exit');
  const extra = Array.from({ length: 12 }, (_, i) => ({ id: 'print' + i, url, title: 'Print ' + i }));
  fs.writeFileSync(manifest, JSON.stringify({ works: [...studio.works, ...extra] }));
  for (const { id } of extra) {
    write(id, 30);
    await pages[0].evaluate(({ id, url }) => {
      const frame = document.createElement('iframe');
      frame.name = id;
      frame.dataset.dialstudioWork = id;
      frame.src = '.' + url;
      document.body.append(frame);
    }, {id, url});
    await pages[0].waitForFunction(id => window.frames[id]?.first === 30, id, { timeout: 6000 });
    await pages[0].frame({ name: id }).evaluate(() => hero.setValue('size', 38));
    await until(() => read(id) === 38, 'write in ' + id);
    await pages[0].locator('iframe[name=' + id + ']').evaluate(element => element.remove());
  }
  assert.equal(process.listenerCount('exit'), exits, 'there is no process listener per visited Work');
  assert.deepEqual(errors, []);
  console.log('Vite and the plain-site proxy isolate same-URL Works, previews, unknown IDs and the default Work');
} finally {
  await browser?.close();
  await proxy?.close();
  await vite?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
