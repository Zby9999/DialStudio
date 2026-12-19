// A real plain site, followed by the same Work in React with Vite HMR.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { dialkit } from '../dist/vite/index.js';
import { startDevProxy } from '../dist/host/index.js';
import { printColors } from './lib/studio-workbench.mjs';
import { dialstudio, until } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'seed-rules-'));
const read = (name = 'ink') => JSON.parse(fs.readFileSync(path.join(project, 'dialstudio/works/print', name + '.json')));
const cli = (...args) => dialstudio(path.join(root, 'dist/writer/cli.js'), project, ...args, '--work=print');
const stage = p => p.frameLocator('iframe.dialstudio-stage');
const click = (p, name) => stage(p).getByRole('button', { name, exact: true }).click();
const size = p => p.getByRole('slider', { name: 'Size', exact: true });
const undo = p => p.keyboard.press('ControlOrMeta+z');
const redo = p => p.keyboard.press('ControlOrMeta+Shift+z');
const errors = [];
const traces = new Map();
let proxy, vite, browser, context;
async function open(address = proxy.workbench) {
  const p = await context.newPage();
  p.setDefaultTimeout(7000);
  p.on('pageerror', e => errors.push(e.stack));
  traces.set(p, []);
  p.on('console', m => {
    if (m.text().startsWith('Print ')) traces.get(p).push(m.text().slice(6));
    if (process.env.DEBUG_SEED && m.type() === 'error') console.log(m.text());
  });
  await p.goto(address + '?work=print');
  await size(p).waitFor();
  return p;
}
async function check(pages, pattern, value, gap = 32) {
  const caption = [pattern, value, 0, gap].join('/');
  await until(() => {
    const file = read();
    return file.values.pattern === pattern && file.values.size === value && !file.seedState?.pending &&
      file.seedState?.seed === pattern && read('paper').values.gap === gap;
  }, 'disk expected ' + caption + ' after ' + pages.map(p => traces.get(p).at(-1)));
  for (const p of pages) await stage(p).getByText(caption, { exact: true }).waitFor();
  console.log(pages.length, 'stages and disk', caption);
}
async function enter(p, n) {
  await p.getByRole('spinbutton').click();
  await p.keyboard.press('ControlOrMeta+a');
  await p.keyboard.type(String(n));
  await p.keyboard.press('Enter');
}
async function drag(p, fraction) {
  const track = size(p);
  const box = await track.boundingBox();
  const before = Number(await track.getAttribute('aria-valuenow'));
  const move = (x, steps) => p.mouse.move(box.x + box.width * x, box.y + box.height / 2, { steps });
  await move(before / 100, 1);
  await p.mouse.down();
  await move(fraction, 6);
  await p.mouse.up();
  const after = Number(await track.getAttribute('aria-valuenow'));
  assert.notEqual(after, before);
  return after;
}
try {
  fs.cpSync(path.join(root, 'scripts/fixtures/seed'), project, { recursive: true });
  fs.mkdirSync(path.join(project, 'dialstudio/works/print'), { recursive: true });
  const manifest = url => fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
    works: ['print', 'other'].map(id => ({ id, title: id, url })),
  }));
  manifest('/');
  for (const [source, target] of [['browser.global.js', 'vendor.js'], ['styles.css', 'styles.css']]) {
    fs.copyFileSync(path.join(root, 'dist/vanilla', source), path.join(project, target));
  }
  const seed = "type: 'seed', default: 7, rules: { size: { min: 20, max: 44, step: 2 } }, derive: s => ({ size: s + 50 })";
  const adapt = name => {
    const file = path.join(project, name);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace("type: 'seed', default: 7", seed)
      .replace("palette: { type: 'seed' }", "palette: { type: 'seed', derive: s => ({ gap: 32 + s }) }"));
  };
  // Keep every pixel of the canvas below the workbench's preview badge.
  const html = path.join(project, 'index.html');
  fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace('<body>', '<body style="padding-top:64px">'));
  adapt('print.js');
  const plain = path.join(project, 'print.js');
  fs.writeFileSync(plain, fs.readFileSync(plain, 'utf8').replace('gap: [32', 'copies: [1, 0, 10, 1], gap: [32'));
  adapt('react.jsx');
  proxy = await startDevProxy({ root: project, serve: project });
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const a = await open();
  await check([a], 7, 57);
  assert.deepEqual(read().defaults, { pattern: 7, size: 62 });
  assert.equal(read().declared.controls.pattern.hasDerive, true);
  assert.doesNotMatch(JSON.stringify(read()), /=>/);
  const b = await open();
  const tabs = [a, b];
  await enter(a, 8);
  await check(tabs, 8, 58);
  const tuned = await drag(a, .79);
  await check(tabs, 8, tuned);
  await click(a, 'Reset ink');
  await check(tabs, 8, 58);
  await undo(a);
  await check(tabs, 8, tuned);
  await enter(a, 7);
  await check(tabs, 7, 57);
  const eight = a.getByRole('listbox').locator('[data-seed="8"]');
  const workFiles = () => ['paper', 'ink'].map(id => {
    const file = path.join(project, 'dialstudio/works/print', id + '.json');
    return [fs.statSync(file).mtimeMs, fs.readFileSync(file, 'utf8')];
  });
  const untouched = workFiles();
  await eight.hover();
  const hover = a.frameLocator('iframe[data-dialstudio-peek]');
  await hover.getByText('8/' + tuned + '/0/32').waitFor();
  const draftPixels = await hover.locator('canvas').screenshot();
  assert.deepEqual(workFiles(), untouched);
  await check(tabs, 7, 57);
  await eight.click();
  await check(tabs, 8, tuned);
  assert.deepEqual(await stage(a).locator('canvas').screenshot(), draftPixels);
  for (const p of tabs) traces.get(p).length = 0;
  const command = cli('batch', JSON.stringify([['set', 'ink.pattern', '9'], ['set', 'ink.size', '44', 'paper.gap', '48']]));
  assert.match(command, /derive pending/);
  await check(tabs, 9, 44, 48);
  assert.deepEqual(read().seedState.generated, { size: 59 });
  for (const p of tabs) {
    assert.deepEqual(traces.get(p), ['9/44/0/48']);
    assert.equal(await size(p).getAttribute('aria-valuenow'), '44');
    assert.equal(await p.getByRole('spinbutton').inputValue(), '9');
    for (const [choice, expected] of [[9, 44], [10, 60]]) {
      await until(async () => {
        const [, green] = await printColors(p.locator('[data-seed="' + choice + '"]'));
        // Keep the JPEG tolerance below half the distance between 44 and 60.
        return Math.abs(green - expected) < 8;
      }, 'both tabs show Cover ' + choice + ' at size ' + expected);
    }
  }
  await stage(b).locator('canvas').click();
  await undo(b);
  await check(tabs, 8, tuned);
  await redo(b);
  await check(tabs, 9, 44, 48);

  // Hold a genuine normalization POST while another command selects again.
  const gate = Promise.withResolvers();
  const isWrite = r => r.postDataJSON().event === 'dialstudio:subject-write';
  await a.route('**/__dialstudio/write', async route => {
    if (isWrite(route.request())) await gate.promise;
    await route.continue();
  });
  const held = a.waitForRequest(r => r.url().endsWith('/__dialstudio/write') && isWrite(r));
  cli('set', 'ink.pattern', '10');
  const late = await held;
  await stage(a).getByText('10/60/0/32').waitFor();
  cli('set', 'ink.pattern', '11');
  await check(tabs, 11, 61);
  gate.resolve();
  await late.response();
  await a.unrouteAll({ behavior: 'wait' });
  await a.waitForTimeout(450);
  await check(tabs, 11, 61);
  // A second command can make a provisional value explicit before either
  // page has published the callback result. Keep both command boundaries.
  const delayed = Promise.withResolvers();
  const block = async route => {
    if (isWrite(route.request())) await delayed.promise;
    await route.continue();
  };
  for (const p of tabs) await p.route('**/__dialstudio/write', block);
  cli('set', 'ink.pattern', '8');
  await stage(a).getByText('8/58/0/32').waitFor();
  await stage(b).getByText('8/58/0/32').waitFor();
  cli('set', 'ink.size', '32');
  assert.deepEqual(read().seedState.pending.explicitKeys, ['size']);
  await a.waitForTimeout(250);
  delayed.resolve();
  for (const p of tabs) await p.unrouteAll({ behavior: 'wait' });
  await check(tabs, 8, 32);
  await undo(b);
  await check(tabs, 8, 58);
  await undo(b);
  await check(tabs, 11, 61);
  const draft = await drag(a, .81);
  await check(tabs, 11, draft);
  await a.getByRole('button', { name: 'Back to Multiview' }).click();
  await a.getByRole('region', { name: 'Multiview' }).getByRole('button', { name: 'other', exact: true }).click();
  await stage(a).getByText('7/57/0/32').waitFor();
  await enter(b, 12);
  await check([b], 12, 62);
  await a.keyboard.press('Escape');
  await a.getByRole('region', { name: 'Multiview' }).getByRole('button', { name: 'print', exact: true }).click();
  await check(tabs, 12, 62);
  await enter(a, 11);
  await check(tabs, 11, draft);
  await Promise.all(tabs.map(p => p.close()));
  manifest('/?ink-only');
  const single = await open();
  await stage(single).getByText('11/' + draft + '//', { exact: true }).waitFor();
  cli('set', 'paper.palette', '3');
  await stage(single).getByText('11/61//', { exact: true }).waitFor();
  assert.deepEqual(read('paper').seedState.pending.explicitKeys, []);
  await stage(single).locator('canvas').click();
  await undo(single);
  await until(() => read('paper').values.palette === 0 && read('paper').seedState.seed === 0,
    'undo before registration restores matching generation metadata');
  await redo(single);
  await until(() => read('paper').values.palette === 3 && read('paper').seedState.pending, 'redo before registration');
  cli('set', 'paper.copies', '2');
  await until(() => read('paper').values.copies === 2, 'edit after provisional selection');
  cli('set', 'paper.gap', '32');
  await until(() => read('paper').seedState.pending.explicitKeys.includes('gap'), 'explicit provisional default');
  await single.waitForTimeout(250);
  await click(single, 'Toggle paper');
  const paper = async (palette, gap) => {
    await stage(single).getByText([11, palette ? 61 : draft, palette, gap].join('/'), { exact: true }).waitFor();
    await until(() => read('paper').values.gap === gap && !read('paper').seedState.pending, 'Paper on disk ' + gap);
  };
  await paper(3, 32);
  await undo(single);
  await paper(3, 35);
  assert.equal(read('paper').values.copies, 2);
  await undo(single);
  await until(() => read('paper').values.copies === 1, 'undo only the intervening edit');
  await paper(3, 35);
  await undo(single);
  await paper(0, 32);
  await redo(single);
  await paper(3, 35);
  await undo(single);
  await paper(0, 32);
  await single.close();
  const fresh = await open();
  cli('set', 'paper.palette', '3', 'paper.gap', '48');
  await stage(fresh).getByText('11/61//', { exact: true }).waitFor();
  await enter(fresh, 10);
  await until(() => read('paper').values.gap === 32, 'provisional fresh selection');
  assert.deepEqual(read('paper').seedState.pending.explicitKeys, []);
  await click(fresh, 'Toggle paper');
  await stage(fresh).getByText('10/60/3/35', { exact: true }).waitFor();
  await enter(fresh, 11);
  await stage(fresh).getByText('11/61/3/48', { exact: true }).waitFor();
  cli('set', 'paper.palette', '0');
  await check([fresh], 11, 61);
  await fresh.close();
  await proxy.close();
  proxy = null;
  cli('set', 'ink.size', '32', 'ink.pattern', '8');
  assert.deepEqual(read().seedState.pending.explicitKeys, ['size']);
  assert.equal(read().seedState.generated.size, 32);

  manifest('/react.html');
  vite = await createServer({ root: project, configFile: false, logLevel: 'error',
    server: { host: '127.0.0.1', port: 0 }, plugins: [dialkit()],
    resolve: { alias: [{ find: /^mallestudio$/, replacement: path.join(root, 'dist/index.js') }] },
  });
  await vite.listen();
  const p = await open(vite.resolvedUrls.local[0] + '__dialstudio');
  await check([p], 8, 32);
  assert.equal(read().seedState.generated.size, 58);
  await enter(p, 9);
  await check([p], 9, 59);
  await p.reload();
  await check([p], 9, 59);
  await enter(p, 8);
  await check([p], 8, 58);
  // A draft can equal the live Seed's default, even though it differs from
  // the candidate default. An inline React callback must preserve that edit.
  cli('set', 'ink.pattern', '9', 'ink.size', '58');
  await check([p], 9, 58);
  await enter(p, 8);
  await check([p], 8, 58);
  await p.locator('[data-seed="9"]').hover();
  const preview = p.frameLocator('iframe[data-dialstudio-peek]');
  await preview.getByText('9/58/0/32').waitFor();
  await p.locator('[data-seed="9"]').click();
  await check([p], 9, 58);
  await enter(p, 8);
  await check([p], 8, 58);
  const react = path.join(project, 'react.jsx');
  const source = () => fs.readFileSync(react, 'utf8');
  await p.locator('button[data-action="save"]').click();
  await until(() => source().includes(seed.replace('default: 7', 'default: 8')), 'sidebar writes only Seed');
  assert.match(source(), /size: \[62, 0, 100, 1\]/);
  await check([p], 8, 58);

  // Vite replaces the imported declaration while React keeps the component
  // and its undo stack. No store hooks are needed in the driver.
  const style = path.join(project, 'style.js');
  const publish = (offset, include = true) => fs.writeFileSync(style,
    `export const config = { pattern: { type: 'seed', default: 8, derive: s => (${include ? '{ size: s + ' + offset + ', weight: 90 }' : '{}'}) },
      ${include ? 'size: [62, 0, 100, 1], weight: [20, 0, 100, 1]' : ''} };`);
  publish(51);
  fs.writeFileSync(react, `import { config } from './style.js';
` + source().replace('function Print()', 'function Print({ settings })')
    .replace(/'Ink', \{[\s\S]*?\}, \{ id: 'ink'/, "'Ink', settings, { id: 'ink'")
    .replace(/createRoot\(document[\s\S]*$/, `const root = createRoot(document.querySelector('main'));
const render = settings => root.render(<Print settings={settings} />);
render(config);
if (import.meta.hot) import.meta.hot.accept('./style.js', m => render(m.config));`));
  await check([p], 8, 59);
  // Only the callback reference changes. The live Seed still generates 59.
  const candidate = p.locator('[data-seed="10"]');
  const peek = p.frameLocator('iframe[data-dialstudio-peek]');
  const picture = expected => until(async () => {
    const [, green] = await printColors(candidate);
    return Math.abs(green - expected) < 10;
  }, 'Cover 10 must show size ' + expected);
  await picture(61);
  await candidate.hover();
  await peek.getByText('10/61/0/32').waitFor();
  const replaceSize = expression => fs.writeFileSync(style, fs.readFileSync(style, 'utf8').replace('s + 51', expression));
  replaceSize('s === 8 ? 59 : 95');
  await picture(95);
  await peek.getByText('10/95/0/32').waitFor();
  await check([p], 8, 59);
  const stageWidth = () => p.locator('iframe.dialstudio-stage').evaluate(frame => frame.clientWidth);
  const previousWidth = await stageWidth();
  await p.setViewportSize({ width: 1260, height: 900 });
  await until(async () => await stageWidth() !== previousWidth && p.evaluate(() => {
    const frame = document.querySelector('iframe[data-dialstudio-peek]');
    return frame?.contentWindow.innerWidth === document.querySelector('iframe.dialstudio-stage').clientWidth;
  }), 'hover follows the resized Stage viewport');
  await picture(95);
  await peek.getByText('10/95/0/32').waitFor();
  assert.equal(await p.locator('iframe[data-dialstudio-preview]').count(), 2);
  const rule = n => fs.writeFileSync(style, `export const config = {
    pattern: { type: 'seed', default: 8, rules: { size: { oneOf: [${n}] } }, derive: s => s === 8 ? { size: 59 } : {} },
    size: [62, 0, 100, 1], weight: [90, 0, 100, 1] };`);
  rule(20);
  await peek.getByText('10/20/0/32').waitFor();
  rule(85);
  await picture(85);
  await peek.getByText('10/85/0/32').waitFor();
  await check([p], 8, 59);
  await p.mouse.move(20, 100);
  publish(52);
  await check([p], 8, 60);
  cli('set', 'ink.size', '62');
  await check([p], 8, 62);
  publish(53);
  await until(() => read().seedState.generated.size === 61, 'callback-only HMR');
  await check([p], 8, 62);
  publish(53, false);
  await until(() => read().retired?.size?.value === 62, 'tuning equal to the declared default retires');
  assert.equal(read().retired.size.default, 61);
  assert.equal(read().retired.weight, undefined);
  publish(53);
  await check([p], 8, 62);
  await size(p).waitFor();
  assert.equal(read().retired, undefined);
  await stage(p).locator('canvas').click();
  await undo(p);
  await check([p], 8, 60);
  const pair = p.locator('.dialkit-pair').getByRole('slider');
  const changePair = n => fs.writeFileSync(style, `export const config = {
    pattern: { type: 'seed', default: 8, derive: s => ({ size: 60, left: s + ${n}, right: 80 - s }) },
    size: [62, 0, 100, 1],
    padding: { type: 'pair', of: { left: 10, right: 10 }, range: [0, 100, 1], lock: 'unlocked' }
  };`);
  const pairAt = (first, second) => until(async () => {
    const positions = await pair.evaluateAll(rows => rows.map(row => {
      const dot = row.querySelector('.dialkit-slider-default').getBoundingClientRect();
      const box = row.getBoundingClientRect();
      return [Number(row.getAttribute('aria-valuenow')), Math.round(100 * (dot.x + dot.width / 2 - box.x) / box.width)];
    }));
    return JSON.stringify(positions) === JSON.stringify([[first, first], [second, second]]);
  }, 'Pair readouts and dots should agree at ' + first + '/' + second);
  changePair(20);
  await pairAt(28, 72);
  await enter(p, 7);
  await pairAt(27, 73);
  await enter(p, 8);
  await pairAt(28, 72);
  changePair(40);
  await pairAt(48, 72);
  console.log('Sidebar Save, callback-only HMR, retirement and restoration without extra undo passed.');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await vite?.close();
  await proxy?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
