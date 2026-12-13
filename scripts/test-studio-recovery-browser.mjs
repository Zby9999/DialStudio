// Keep real pages open across incomplete editor saves, membership changes
// and a server restart. None of these operations can change the other Work.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startDevProxy } from '../dist/host/index.js';
import { dialstudio, heroFileText, until } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'studio-recovery-'));
const manifest = path.join(project, 'dialstudio/studio.json');
const file = id => path.join(project, 'dialstudio/works', id, 'hero.json');
const read = id => JSON.parse(fs.readFileSync(file(id), 'utf8')).values.size;
const write = (id, size) => fs.writeFileSync(file(id), heroFileText({ size, gap: 8 }));
const list = (...ids) => fs.writeFileSync(manifest, JSON.stringify({
  works: ids.map(id => ({ id, title: id, url: '/scene.html' })),
}));
const serve = port => startDevProxy({ root: project, serve: project, port });
const errors = [];
let browser, proxy;

async function open(id, preview = false) {
  const page = await browser.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(proxy.origin);
  await page.evaluate(({id, preview}) => {
    const frame = document.createElement('iframe');
    frame.name = 'scene';
    if (id !== null) frame.dataset.dialstudioWork = id;
    frame.dataset.dialstudioStage = '';
    if (preview) frame.dataset.dialstudioPreview = '';
    frame.src = '/scene.html';
    document.body.append(frame);
  }, {id, preview});
  await page.waitForFunction(() => window.frames.scene?.hero, null, { timeout: 6000 });
  return {
    page,
    size: () => page.evaluate(() => window.frames.scene.hero.values.size),
    set: n => page.evaluate(v => window.frames.scene.hero.setValue('size', v), n),
    expect: n => page.waitForFunction(v => window.frames.scene?.hero?.values.size === v, n, { timeout: 7000 }),
  };
}

try {
  fs.copyFileSync(path.join(root, 'dist/vanilla/browser.global.js'), path.join(project, 'vendor.js'));
  fs.writeFileSync(path.join(project, 'index.html'), '<!doctype html><head></head><body><button>Back</button></body>');
  fs.writeFileSync(path.join(project, 'scene.html'), `<!doctype html><head></head><body>
    <script src="./vendor.js"></script><script>
      window.hero = DialKit.createDialKit('Hero', {size: [40,0,100,1],gap: [8,0,32,1]}, {id:'hero'});
    </script></body>`);
  for (const id of ['first', 'second']) fs.mkdirSync(path.dirname(file(id)), { recursive: true });
  write('second', 32);
  fs.writeFileSync(file('first'), '{"values":');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const exits = process.listeners('exit');
  proxy = await serve();
  // A temporary outage cannot leave editable controls bound to a throwaway
  // registration. Exercise the actual host, including its parent navigation.
  const bench = await browser.newPage();
  await bench.goto(proxy.workbench + '?page=/scene.html');
  const stage = bench.locator('iframe[data-dialstudio-stage]').first();
  await stage.waitFor();
  await bench.getByRole('slider').first().waitFor();
  list('first', 'second');
  await stage.evaluate(frame => {
    frame.dataset.dialstudioWork = 'first';
    frame.contentWindow.location.reload();
  });
  await bench.frameLocator('iframe[data-dialstudio-stage]').getByRole('alertdialog').waitFor({ timeout: 4500 });
  await bench.waitForTimeout(220);
  assert.equal(await bench.getByRole('slider').count(), 0, 'temporary values are not editable');
  await stage.evaluate(frame => {
    delete frame.dataset.dialstudioWork;
    frame.contentWindow.location.reload();
  });
  await bench.getByRole('slider').first().waitFor({timeout: 2800});
  assert.equal(await stage.getAttribute('data-dialstudio-snapshot'), null);
  await bench.close();
  const [a, preview] = await Promise.all([open('first'), open('first', true)]);
  await a.page.frameLocator('iframe[name=scene]').getByRole('alertdialog').waitFor();
  await a.page.getByRole('button', { name: 'Back' }).click({ timeout: 2000 });
  await a.page.waitForTimeout(350);
  assert.equal(fs.readFileSync(file('first'), 'utf8'), '{"values":');
  write('first', 85);
  await a.expect(85);
  await preview.expect(85);
  await a.page.waitForTimeout(350);
  assert.equal(read('first'), 85, 'an incomplete initial read did not replace existing tuning');
  const b = await open('second');
  await b.expect(32);
  fs.writeFileSync(manifest, '{"works":');
  await a.set(72);
  await a.page.waitForTimeout(420);
  assert.equal(read('first'), 85, 'no publication while the manifest cannot be validated');
  list('first', 'second');
  await until(() => read('first') === 72, 'the rejected edit recovers when the manifest is complete');
  await a.expect(72);
  assert.equal(await preview.size(), 85, 'a recovered preview is still read-only');
  assert.equal(await b.size(), 32);
  fs.unlinkSync(manifest);
  const delayed = await open('second');
  await a.set(65);
  await delayed.page.frameLocator('iframe[name=scene]').getByRole('alertdialog').waitFor({ timeout: 3000 });
  await a.page.waitForTimeout(350);
  assert.equal(read('first'), 72);
  list('first', 'second');
  await delayed.expect(32);
  await until(() => read('first') === 65, 'a missing manifest during file replacement preserves unsaved edits');
  await delayed.page.close();
  const {port} = proxy;
  await proxy.close();
  assert.deepEqual(process.listeners('exit'), exits, 'closing the server releases all Work inboxes');
  write('first', 64);
  proxy = await serve(port);
  await a.expect(64);
  await b.set(19);
  await until(() => read('second') === 19, 'the second Work publishes after reconnect');
  assert.equal(read('first'), 64);
  // A page edit reaches staging while another writer owns the guard.
  // Revoke membership before the staged rename gets its turn.
  const dir = path.dirname(file('first'));
  const lock = fs.mkdtempSync(path.join(dir, '.dialstudio-publish-' + process.pid + '-'));
  await a.set(51);
  await until(() => fs.readdirSync(dir).some(name => name.endsWith('.tmp')), 'the page staged its edit');
  list('second');
  fs.rmdirSync(lock);
  await until(() => fs.readdirSync(dir).every(name => !name.endsWith('.tmp')), 'the edit settled');
  assert.equal(read('first'), 64, 'withdrawal cancels even a queued write');
  write('first', 57);
  write('second', 22);
  await b.expect(22);
  await a.page.waitForTimeout(220);
  assert.equal(await a.size(), 51, 'withdrawn Works receive no further notifications');
  await a.set(24);
  await a.page.waitForTimeout(350);
  assert.equal(read('first'), 57, 'withdrawn Works cannot write');
  assert.equal(read('second'), 22);
  fs.mkdirSync(path.dirname(file('default')), {recursive: true});
  write('default', 27);
  list('second', 'default');
  const [named, legacy] = await Promise.all([open('default'), open(null)]);
  await named.expect(27);
  await legacy.expect(27);
  await named.page.evaluate(() => {
    const child = window.frames.scene;
    child.events = [];
    child[Symbol.for('dialstudio.subjectFiles')].subscribe((id, file, time, command) => {
      if (command && id === 'hero') child.events.push(file.values.size);
    });
  });
  fs.unlinkSync(manifest);
  const cli = path.join(root, 'dist/writer/cli.js');
  for (const value of ['36', '27']) dialstudio(cli, project, 'set', 'hero.size', value);
  await legacy.expect(27);
  await named.page.waitForTimeout(180);
  assert.deepEqual(await named.page.evaluate(() => window.frames.scene.events), []);
  list('second', 'default');
  await named.page.waitForFunction(() => window.frames.scene.events.length >= 2, null, {timeout: 3500});
  assert.deepEqual(await named.page.evaluate(() => window.frames.scene.events), [36, 27], 'interrupted saves retain both command boundaries');
  list('second');
  write('default', 31);
  await legacy.expect(31);
  await named.page.waitForTimeout(250);
  assert.equal(await named.size(), 27, 'a withdrawn explicit default stops following legacy edits');
  await proxy.close();
  proxy = await serve(port);
  // Wait for established clients to rejoin a host with no named Work cache.
  write('second', 23);
  await b.expect(23);
  await legacy.set(33);
  await until(() => read('default') === 33, 'legacy changes are independent of membership');
  await named.page.waitForTimeout(250);
  assert.equal(await named.size(), 27, 'a withdrawn explicit default ignores page changes too');
  assert.deepEqual(errors, []);
  console.log('Named snapshots, temporary read failures, preview recovery, reconnect and withdrawal are isolated');
} finally {
  await browser?.close();
  await proxy?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
