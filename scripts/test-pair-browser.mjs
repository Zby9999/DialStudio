// Run after npm run build. The paired control (Ticket #22). A Vite page (scripts/fixtures/pair) declares one Subject
// with two pairs: `padding` (padLeft, padRight) with a lock, `margin` (marginTop, marginBottom) without. Its file starts
// padLeft off its default. Driven headlessly with a real pointer, twice: the React sidebar in the workbench
// (/__dialstudio), and the vanilla floating panel on vanilla.html. Checks: one row holds both values, each adjusted on
// its own and read by its own key in the component; each value has the slider's default dot and detent and no reset
// button; the lock button shows only where a lock is declared, and while locked a drag on either keeps both equal; the
// lock is kept in the Subject file and survives a reload.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'pair-'));
fs.cpSync(path.join(root, 'scripts/fixtures/pair'), project, { recursive: true });
const subjectFile = (key) => JSON.parse(fs.readFileSync(path.join(project, `dialstudio/works/default/${key}.json`), 'utf8'));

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
      { find: /^mallestudio\/vanilla\/styles\.css$/, replacement: dist('vanilla/styles.css') },
      { find: /^mallestudio\/vanilla$/, replacement: dist('vanilla/index.js') },
      { find: /^mallestudio\/styles\.css$/, replacement: dist('styles.css') },
      { find: /^mallestudio\/store$/, replacement: dist('store/index.js') },
      { find: /^mallestudio$/, replacement: dist('index.js') },
    ],
  },
});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');

async function until(check, message, timeout = 5000) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      if (await check()) return;
    } catch {}
    if (Date.now() > end) assert.fail(message);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Drag a slider's handle from one fraction of its track to another, pixel by pixel, calling `each` after every move. */
async function drag(page, slider, from, to, each = async () => {}) {
  const box = await slider.boundingBox();
  const y = box.y + box.height / 2;
  const at = (fraction) => Math.round(box.x + fraction * box.width);
  await page.mouse.move(at(from), y);
  await page.mouse.down();
  const step = at(to) > at(from) ? 1 : -1;
  await page.mouse.move(at(from) + 4 * step, y);
  for (let x = at(from) + 5 * step; step > 0 ? x <= at(to) : x >= at(to); x += step) {
    await page.mouse.move(x, y);
    await each();
  }
  await page.mouse.up();
}

/** One renderer's run. `panel()` is where the controls are, `out()` what the component read, `store()` evaluates in the store's document. */
async function check({ name, page, panel, out, store, subject, reload }) {
  const values = () => store((id) => globalThis[Symbol.for('dialkit.v2.DialStore')].getValues(id), subject);
  const row = (key) => panel().locator(`.dialkit-control[data-dial-path="${key}"]`);
  const left = () => panel().getByRole('slider', { name: '内边距 左边距', exact: true });
  const right = () => panel().getByRole('slider', { name: '内边距 右边距', exact: true });
  const lock = () => panel().getByRole('button', { name: 'Lock 内边距', exact: true });
  await left().waitFor();

  // 1. One row: the two values side by side, each with its own name, and no label for the pair (#63); the pair's
  // label stays in the values' and the lock's accessible names. The component reads each value by its own key.
  const [a, b] = [await left().boundingBox(), await right().boundingBox()];
  assert.ok(Math.abs((a.y + a.height / 2) - (b.y + b.height / 2)) < 2, `${name}: both values sit in one row`);
  assert.ok(a.x + a.width <= b.x, `${name}: left before right`);
  assert.ok(await left().getByText('左边距', { exact: true }).isVisible(), `${name}: the first value shows its own name`);
  assert.ok(await right().getByText('右边距', { exact: true }).isVisible(), `${name}: the second value shows its own name`);
  for (const [key, label] of [['padding', '内边距'], ['margin', '外边距'], ['position', '位置']]) {
    assert.equal(await row(key).getByText(label).count(), 0, `${name}: the row of ${key} does not show the pair's label`);
  }
  // Only the two values and, where declared, the lock: the first value starts the row, nothing stands before it.
  const rowBox = await row('padding').locator('.dialkit-pair').boundingBox();
  assert.ok(Math.abs(a.x - rowBox.x) < 2, `${name}: the first value starts the row (${a.x} vs ${rowBox.x})`);
  // The lock is last, in a place of its own right of the second value, ending the row.
  const lockBox = await lock().boundingBox();
  assert.ok(lockBox.x >= b.x + b.width, `${name}: the lock is right of the second value`);
  assert.ok(Math.abs(lockBox.x + lockBox.width - (rowBox.x + rowBox.width)) < 2, `${name}: the lock ends the row`);
  // A pair without a lock leaves no room for one: its two values fill the row.
  const marginRow = await row('margin').locator('.dialkit-pair').boundingBox();
  const marginEnd = await panel().getByRole('slider', { name: '外边距 下边距', exact: true }).boundingBox();
  assert.ok(Math.abs(marginEnd.x + marginEnd.width - (marginRow.x + marginRow.width)) < 2, `${name}: without a lock the second value ends the row`);
  assert.deepEqual(JSON.parse(await out()), { padLeft: 30, padRight: 16, marginTop: 8, marginBottom: 24, padding: false, x: 0, y: 0 }, `${name}: the component reads each value by its own key`);

  // A position: each value has its own range, both reach their negative ends; no lock.
  const x = panel().getByRole('slider', { name: '位置 水平', exact: true });
  const y = panel().getByRole('slider', { name: '位置 垂直', exact: true });
  await drag(page, x, 0.5, -0.1);
  await drag(page, y, 0.5, 1.1);
  assert.deepEqual([(await values()).x, (await values()).y], [-100, 50], `${name}: X and Y each follow their own range`);
  assert.equal(await row('position').getByRole('button').count(), 0, `${name}: a position has no lock`);

  // 2. Each value is adjusted on its own while unlocked.
  await drag(page, right(), 0.25, 0.75);
  const afterRight = await values();
  assert.equal(afterRight.padLeft, 30, `${name}: dragging the right value leaves the left one alone`);
  assert.ok(afterRight.padRight > 40, `${name}: the right value follows its drag (${afterRight.padRight})`);
  await until(async () => JSON.parse(await out()).padRight === afterRight.padRight, `${name}: the component sees the right value`);

  // 3. Default marker as on a slider: a dot on each value's track, the detent on a drag, no reset button.
  assert.equal(await left().locator('.dialkit-slider-default').count(), 1, `${name}: the left value has a default dot`);
  assert.equal(await right().locator('.dialkit-slider-default').count(), 1, `${name}: the right value has a default dot`);
  const readings = [];
  await drag(page, left(), 0.6, 0.1, async () => readings.push((await values()).padLeft));
  const held = readings.filter((v) => v === 16).length;
  assert.ok(held >= 8, `${name}: a drag across the left value's default holds there (held ${held})`);
  assert.equal(await row('padding').locator('.dialkit-reset').count(), 0, `${name}: a pair, like a slider, has no reset button`);

  // 4. The lock: only on a pair that declares one. Locking makes them equal; a drag on either keeps them equal.
  assert.equal(await row('margin').getByRole('button').count(), 0, `${name}: a pair without a declared lock has no lock button`);
  assert.equal(await lock().getAttribute('aria-pressed'), 'false', `${name}: starts unlocked, as declared`);
  const before = await values();
  await lock().click();
  assert.equal(await lock().getAttribute('aria-pressed'), 'true', `${name}: the lock is on`);
  let now = await values();
  assert.equal(now.padding, true, `${name}: the lock state is a value of the pair's key`);
  assert.equal(now.padRight, before.padLeft, `${name}: locking makes the second value equal the first`);
  const pairs = [];
  await drag(page, left(), 0.3, 0.7, async () => { const v = await values(); pairs.push([v.padLeft, v.padRight]); });
  await drag(page, right(), 0.8, 0.2, async () => { const v = await values(); pairs.push([v.padLeft, v.padRight]); });
  assert.ok(pairs.length > 20 && pairs.every(([l, r]) => l === r), `${name}: while locked, both values stay equal through drags on either`);
  now = await values();
  await until(async () => { const o = JSON.parse(await out()); return o.padLeft === now.padLeft && o.padRight === now.padLeft && o.padding === true; }, `${name}: the component sees both locked values`);

  // 5. The lock is kept in the Subject file and survives a reload.
  await until(() => { const f = subjectFile(subject).values; return f.padding === true && f.padLeft === now.padLeft && f.padRight === now.padLeft; }, `${name}: the lock and the values are kept in the file`);
  await reload();
  await left().waitFor();
  assert.equal(await lock().getAttribute('aria-pressed'), 'true', `${name}: after a reload the pair is still locked`);
  await drag(page, left(), 0.5, 0.9);
  now = await values();
  assert.equal(now.padLeft, now.padRight, `${name}: and still moves both together`);

  // A locked pair whose file holds two different values (edited by hand) is shown equal: the second takes the first.
  // First let the page's own write from the drag land, so the edit is not one the page has not seen.
  await until(async () => subjectFile(subject).values.padLeft === (await values()).padLeft, `${name}: the drag is kept in the file`);
  await new Promise((resolve) => setTimeout(resolve, 400));
  const edited = subjectFile(subject);
  Object.assign(edited.values, { padLeft: 10, padRight: 40 });
  fs.writeFileSync(path.join(project, `dialstudio/works/default/${subject}.json`), JSON.stringify(edited, null, 2) + '\n');
  await until(async () => { const v = await values(); return v.padLeft === 10 && v.padRight === 10; }, `${name}: a locked pair read unequal from the file is shown equal`);

  // 6. Unlocking is kept too, and the values go their own ways again.
  await lock().click();
  await until(() => subjectFile(subject).values.padding === false, `${name}: unlocking is kept in the file`);
  await drag(page, right(), 0.5, 0.1);
  now = await values();
  assert.notEqual(now.padLeft, now.padRight, `${name}: unlocked, a drag moves one value only`);
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  // React, in the workbench sidebar.
  await page.goto(`${origin}/__dialstudio`);
  const stage = () => page.frameLocator('iframe[data-dialstudio-stage]');
  await stage().locator('#out').waitFor();
  const frame = () => page.frames().find((f) => f !== page.mainFrame());
  await check({
    name: 'React',
    page,
    panel: () => page.locator('[data-dialstudio-sidebar]'),
    out: () => stage().locator('#out').textContent(),
    store: (fn, arg) => frame().evaluate(fn, arg),
    subject: 'box',
    reload: async () => { await page.reload(); await stage().locator('#out').waitFor(); },
  });

  // Vanilla, its own floating panel on the page.
  await page.goto(`${origin}/vanilla.html`);
  await check({
    name: 'vanilla',
    page,
    panel: () => page.locator('.dialkit-root'),
    out: () => page.locator('#out').textContent(),
    store: (fn, arg) => page.evaluate(fn, arg),
    subject: 'vbox',
    reload: async () => { await page.reload(); await page.locator('#out').waitFor(); },
  });

  // A Subject file still holding values of the removed XY pad (#56): `{ x, y }` under the pair's own key, and under
  // a key nothing declares any more. The page does not break; both are values nothing declares, so they are left
  // out of the Subject's values, and the file the page writes back no longer has them.
  for (const { subject, open, store } of [
    { subject: 'box', open: async () => { await page.goto(`${origin}/__dialstudio`); await page.frameLocator('iframe[data-dialstudio-stage]').locator('#out').waitFor(); }, store: (fn, arg) => page.frames().find((f) => f !== page.mainFrame()).evaluate(fn, arg) },
    { subject: 'vbox', open: async () => { await page.goto(`${origin}/vanilla.html`); await page.locator('#out').waitFor(); }, store: (fn, arg) => page.evaluate(fn, arg) },
  ]) {
    const stale = path.join(project, `dialstudio/works/default/${subject}.json`);
    const before = JSON.parse(fs.readFileSync(stale, 'utf8'));
    const old = structuredClone(before);
    Object.assign(old.values, { position: { x: 40, y: -10 }, offset: { x: 0.5, y: -0.5 } });
    Object.assign(old.defaults, { position: { x: 0, y: 0 }, offset: { x: 0, y: 0 } });
    old.declared.controls.offset = { type: 'pad', x: [0, -1, 1, 0.01], y: [0, -1, 1, 0.01] };
    fs.writeFileSync(stale, JSON.stringify(old, null, 2) + '\n');
    await open();
    const values = await store((id) => globalThis[Symbol.for('dialkit.v2.DialStore')].getValues(id), subject);
    assert.equal('position' in values, false, `${subject}: a pad value under the pair's key is not a value`);
    assert.equal('offset' in values, false, `${subject}: nor one under a key nothing declares`);
    assert.deepEqual([values.x, values.y], [before.values.x, before.values.y], `${subject}: the position's own values are untouched`);
    await until(() => {
      const written = JSON.parse(fs.readFileSync(stale, 'utf8'));
      return !('offset' in written.values) && !('position' in written.values) && !('offset' in written.declared.controls);
    }, `${subject}: the file the page writes back has no pad values left`);
  }

  // The runtime check behind the command line (Ticket #11): a value's name over its limit (#34: five CJK characters
  // fit, as the fixture's names show without an error; seven do not), written into the file by hand, is listed above
  // the controls in development and reported once on the console. The pair's own label, not drawn, is still checked
  // against a control's limit, and the report names it.
  const file = path.join(project, 'dialstudio/works/default/vbox.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.structure.controls.marginBottom = { label: '下方的外侧边距' };
  data.structure.controls.margin = { label: '上下两侧的外边距的大小' };
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  await until(async () => (await page.locator('[data-dialstudio-label-errors] li').allTextContents()).some((text) => text.startsWith('vbox.marginBottom: the label "下方的外侧边距" is 7 wide')),
    'vanilla: a value name over its limit is listed above the controls');
  await until(async () => (await page.locator('[data-dialstudio-label-errors] li').allTextContents()).some((text) => text.startsWith('vbox.margin: the label "上下两侧的外边距的大小"')),
    "vanilla: the pair's own label over its limit is listed too");
  const pairReported = errors.filter((text) => text.includes('vbox.margin:'));
  assert.equal(pairReported.length, 1, "the pair's label is reported once on the console");
  errors.splice(errors.indexOf(pairReported[0]), 1);
  const reported = errors.filter((text) => text.includes('vbox.marginBottom'));
  assert.equal(reported.length, 1, 'and reported once on the console');
  errors.splice(errors.indexOf(reported[0]), 1);

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Pair: one row, two values read by their own keys, default dots and detent, no reset button, lock only where declared, locked drags keep both equal, lock kept in the file across a reload, a hand-edited locked pair shown equal, a position with its own negative ranges — React and vanilla passed; a value name over its limit is reported; values left by the removed XY pad are dropped');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
