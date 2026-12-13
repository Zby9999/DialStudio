// Generated controls in the actual workbench and the vanilla page's own floating panel.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { dialkit } from '../dist/vite/index.js';
import { dialstudio, until } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'seed-controls-'));
const fixture = path.join(root, 'scripts/fixtures/default-marker');
for (const file of ['index.html', 'vanilla.html', 'main.js', 'vanilla.js']) {
  fs.copyFileSync(path.join(fixture, file), path.join(project, file));
}
fs.writeFileSync(path.join(project, 'config.js'), `
export const CONFIG = {
  pattern: { type: 'seed', default: 7,
    rules: { size: { min: 20, max: 44, step: 2 }, accent: { oneOf: ['var(--brand)'] } },
    derive: s => ({
      left: s + 30, right: 80 - s, visible: false, title: 'Print ' + s, shape: 'circle', cover: 'blue.svg',
      enter: { type: 'spring', visualDuration: 0.6, bounce: 0.45 },
    }),
  },
  size: [60, 0, 100, 1], gap: [50, 0, 100, 1],
  padding: { type: 'pair', of: { left: 10, right: 10 }, range: [0, 100, 1], lock: 'unlocked' },
  visible: true, title: 'Original',
  accent: { type: 'color', default: '#ff0000', tokens: ['--brand'] },
  shape: { type: 'select', options: ['square', 'circle'], default: 'square' },
  cover: { type: 'image', options: ['red.svg', 'blue.svg'], default: 'red.svg' },
  enter: { type: 'spring', visualDuration: 0.4, bounce: 0.2 },
};`);
const server = await createServer({ root: project, configFile: false, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 }, plugins: [dialkit()],
  resolve: { alias: ['vanilla/styles.css', 'styles.css', 'vanilla', ''].map(name => ({
    find: name ? 'dialstudio/' + name : 'dialstudio',
    replacement: path.join(root, 'dist', name.endsWith('.css') ? name : name + '/index.js'),
  })) },
});
const browser = await chromium.launch({ channel: 'chrome' });
const errors = [];
async function dot(slider, percent) {
  const mark = slider.locator('.dialkit-slider-default');
  // The handle covers the mark at the default. Measure its layout in either state.
  const track = await slider.boundingBox();
  const box = await mark.evaluate(el => el.getBoundingClientRect().toJSON());
  const position = (box.x + box.width / 2 - track.x) / track.width * 100;
  assert.ok(Math.abs(percent - position) < 1, 'expected dot at ' + percent + '%, saw ' + position + '%');
}
const value = async slider => Number(await slider.getAttribute('aria-valuenow'));
async function detent(page, slider, target) {
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  const move = dx => page.mouse.move(box.x + box.width * target / 100 + dx, box.y + box.height / 2);
  await move(-23);
  await page.mouse.down();
  await move(-12);
  assert.ok(await value(slider) < target);
  for (let dx = -5.5; dx <= 5.5; dx++) {
    await move(dx);
    assert.equal(await value(slider), target);
  }
  await move(10);
  assert.ok(await value(slider) > target);
  await move(3);
  await page.mouse.up();
  assert.equal(await value(slider), target);
}
async function run(subject, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1100 } });
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => errors.push(e.message));
  const read = () => JSON.parse(fs.readFileSync(path.join(project, 'dialstudio/works/default', subject + '.json')));
  const set = (key, v) => dialstudio(path.join(root, 'dist/writer/cli.js'), project, 'set', subject + '.' + key, String(v));
  const slider = name => page.getByRole('slider', { name, exact: true });
  const size = slider('Size');
  await page.goto(server.resolvedUrls.local[0] + url);
  await size.waitFor();
  await until(() => read().values.size === 38, 'Seed 7 generated Size');
  const mode = name => page.getByRole('radio', { name, exact: true }).click();
  const duration = slider('Duration');
  await dot(slider('Bounce'), 45);
  await mode('Easing');
  assert.equal(await duration.locator('.dialkit-slider-default:visible').count(), 0);
  await duration.press('ArrowRight');
  assert.equal(await value(duration), 0.35);
  await mode('Time');
  await until(() => read().values.enter.bounce === 0.45, 'Time mode remembered');
  set('pattern', 8);
  await until(async () => await value(size) === 32, 'next Seed');
  await mode('Easing');
  assert.equal(await value(duration), 0.3, 'new choice must not inherit the previous easing');
  const reset = key => page.getByRole('button', { name: 'Reset ' + key + ' to default', exact: true });
  await reset('Enter').click();
  await until(() => read().values.enter.bounce === 0.45, 'Transition reset');
  assert.deepEqual(read().values.enter, { type: 'spring', visualDuration: 0.6, bounce: 0.45 });
  assert.equal(await reset('Enter').count(), 0);
  if (subject === 'card') {
    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => await value(duration) === 0.3, 'undo restores easing');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await dot(slider('Bounce'), 45);
  }
  set('pattern', 7);
  await until(async () => await value(size) === 38, 'first Seed');
  await mode('Easing');
  assert.equal(await value(duration), 0.35, 'return to previous easing');
  await reset('Enter').click();
  await until(() => read().values.enter.bounce === 0.45, 'restored generated transition');
  assert.equal(await page.locator('.dialkit-reset').count(), 0);
  const targets = [
    ['Title', 'Edited', 'Print 7'], ['Accent', '#112233', 'var(--brand)'], ['Shape', 'square', 'circle'],
    ['Visible', true, false], ['Cover', 'red.svg', 'blue.svg'],
  ];
  for (const [name, tuned, generated] of targets) {
    const key = name.toLowerCase();
    set(key, tuned);
    await reset(name).click();
    await until(() => read().values[key] === generated, name + ' reset to ' + generated);
    assert.equal(await reset(name).count(), 0);
    if (subject === 'card') {
      await page.keyboard.press('ControlOrMeta+z');
      await until(() => read().values[key] === tuned, 'undo ' + key);
      await page.keyboard.press('ControlOrMeta+Shift+z');
      await until(() => read().values[key] === generated, 'redo ' + key);
    }
  }
  await dot(size, 38);
  await dot(slider('Gap'), 50);
  await detent(page, size, 38);
  await size.press('ArrowRight');
  assert.equal(await value(size), 39);
  await size.press('Enter');
  const input = page.getByRole('textbox', { name: 'Size value' });
  await input.fill('37');
  await input.press('Enter');
  assert.equal(await value(size), 37);
  await until(() => read().values.size === 37, 'typed number');
  set('pattern', 8);
  await until(async () => await value(size) === 32, 'changed Seed');
  await dot(size, 32);
  await detent(page, size, 32);
  const pair = page.locator('.dialkit-pair').getByRole('slider');
  const lock = page.locator('.dialkit-pair-lock');
  await dot(pair.first(), 38);
  await dot(pair.last(), 72);
  await lock.click();
  await dot(pair.last(), 38);
  await detent(page, pair.last(), 38);
  assert.equal(await value(pair.first()), 38);
  await lock.click();
  await dot(pair.last(), 72);
  await detent(page, pair.last(), 72);
  assert.equal(await value(pair.first()), 38);
  await page.close();
  console.log(subject, 'Seed defaults and 12px detent passed');
}
try {
  await server.listen();
  await run('card', '__dialstudio');
  await run('vcard', 'vanilla.html');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
