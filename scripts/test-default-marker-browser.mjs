// Run after npm run build. The default value, visible and easy to go back to (Ticket #14). A Vite page
// (scripts/fixtures/default-marker) declares one Subject with a slider, two sliders whose default falls under their
// label, and one of every control without a track, its file starting them off their defaults. Driven headlessly with a
// real pointer, twice: the React sidebar in the workbench (/__dialstudio), and the vanilla floating panel on
// vanilla.html. Checks the dot at the slider's default, and at the track's bottom edge where the label would cover it;
// the detent (a drag crossing the default holds there for a stretch of pointer travel, then
// carries on and still reaches the end; releasing inside it leaves the default exactly); no detent for keys or
// typed values; a reset button on each control without a track only while it is off its default; and a reset
// is kept in the Subject file like any other change. Also checks outside presses in the stage (#130).
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));
const { DEFAULT_DETENT_PX } = await import(path.join(root, 'dist/index.js'));
assert.equal(typeof DEFAULT_DETENT_PX, 'number', 'the detent span is exported');

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'default-marker-'));
fs.cpSync(path.join(root, 'scripts/fixtures/default-marker'), project, { recursive: true });
// Exercise Vite's relative font URLs independently of the embedded host and vanilla styles.
fs.cpSync(path.join(root, 'src/styles'), path.join(project, 'styles'), { recursive: true });
fs.writeFileSync(path.join(project, 'theme.html'), '<link rel="icon" href="data:,"><link rel="stylesheet" href="/styles/theme.css">');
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

const DEFAULTS = {
  size: 40,
  accent: '#ff0000',
  shape: 'square',
  visible: true,
  outline: false,
  title: 'Hello',
  enter: { type: 'spring', visualDuration: 0.4, bounce: 0.2 },
};
// Controls without a track, by label; the file starts all but Outline off their default.
const RESETTABLE = { Accent: 'accent', Shape: 'shape', Visible: 'visible', Title: 'title', Enter: 'enter', Cover: 'cover' };

/** Where the dot's centre sits on a track's box for a default at `fraction` of the range: the 4px handle's centre. */
const dotCentre = (box, fraction) => box.x + Math.min(Math.max(2, fraction * box.width), box.width - 2);

/**
 * One renderer's run. `panel` is where the controls are, `store()` evaluates in the document that holds the store.
 */
async function check({ name, page, panel, store, subject }) {
  const values = () => store((id) => globalThis[Symbol.for('dialkit.v2.DialStore')].getValues(id), subject);
  const setValue = (path, value) => store(([id, p, v]) => globalThis[Symbol.for('dialkit.v2.DialStore')].updateValue(id, p, v), [subject, path, value]);
  const slider = panel.getByRole('slider', { name: 'Size', exact: true });
  const reset = (label) => panel.getByRole('button', { name: `Reset ${label} to default`, exact: true });
  await slider.waitFor();

  await page.evaluate(() => document.fonts.ready);
  assert.match(await slider.locator('.dialkit-slider-value').evaluate(el => getComputedStyle(el).fontFamily), /Chakra Petch/);
  assert.equal(await page.evaluate(() => [...document.fonts].some(face =>
    face.family.includes('Chakra Petch') && face.status === 'loaded')), true, `${name}: numeric font loaded`);

  // At 280px the 85% dot overlaps the pill padding but clears the digits.
  // At 90% the dot would clear one digit but overlap three. Reserve all three throughout.
  for (const [key, dropped, max] of [['距离随机', false, 1], ['右端', true, 1], ['左端', true, 1], ['位数', true, 100]]) {
    const row = panel.getByRole('slider', { name: key, exact: true });
    await row.evaluate(el => { el.parentElement.style.width = '280px'; });
    const mark = row.locator('.dialkit-slider-default');
    const box = await row.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + 10, y);
    await page.mouse.down();
    await page.mouse.move(box.x, y);
    assert.equal(await row.getAttribute('aria-valuenow'), '0');
    const positions = new Set();
    const sample = () => mark.evaluate(el => {
      const { y, height } = el.getBoundingClientRect();
      return [el.hasAttribute('data-under-text'), y, height].join(',');
    });
    for (let i = 0; i <= 100; i++) {
      await page.mouse.move(box.x + i * box.width / 100, y);
      positions.add(await sample());
    }
    await page.mouse.up();
    assert.equal(await row.getAttribute('aria-valuenow'), String(max));
    positions.add(await sample());

    assert.equal(positions.size, 1, `${name}: ${key} marker moved during drag: ${[...positions]}`);
    assert.equal(await mark.evaluate(el => el.hasAttribute('data-under-text')), dropped);
    await row.evaluate(el => el.parentElement.style.removeProperty('width'));
  }

  // 1. A dot on the track at the default, where the handle sits for that value; it stays put as the value moves.
  const track = await slider.boundingBox();
  const dot = slider.locator('.dialkit-slider-default');
  assert.equal(await dot.count(), 1, `${name}: the slider has one default dot`);
  const dotBox = await dot.boundingBox();
  assert.ok(dotBox.width > 0 && dotBox.height > 0, `${name}: the dot is visible`);
  // The dot is centred where the 4px handle's centre sits for the default.
  const expected = dotCentre(track, 0.4);
  assert.ok(Math.abs(dotBox.x + dotBox.width / 2 - expected) < 1.5, `${name}: the dot sits at the default (40 of 0–100): ${dotBox.x + dotBox.width / 2} vs ${expected}`);
  assert.equal((await values()).size, 70, `${name}: the slider starts off its default`);
  assert.equal(await slider.locator('.dialkit-slider-handle[data-at-default]').count(), 0, `${name}: off its default, the handle keeps its usual colour`);
  assert.equal(await reset('Size').count(), 0, `${name}: a slider has no reset button`);
  // Clear of the text, the dot is centred on the track's height.
  assert.ok(Math.abs(dotBox.y + dotBox.height / 2 - (track.y + track.height / 2)) < 1, `${name}: clear of the text, the dot sits on the track's middle`);

  // 1b. Where the label's or value's text would cover the dot (the handle dims there for the same reason), the dot
  // drops to the track's bottom edge, at the same x, clear of the text: under the label off the default (跟随转动, 3
  // of 0–20) and on it (渲染倍数, 1.15 of 1–2, where the dimmed handle no longer stands in for it), and under the
  // value (末端, 95 of 0–100).
  for (const [label, fraction, side, onDefault] of [['跟随转动', 0.15, 'label', false], ['渲染倍数', 0.15, 'label', true], ['末端', 0.95, 'value', false]]) {
    const row = panel.getByRole('slider', { name: label, exact: true });
    const trackBox = await row.boundingBox();
    const text = await row.locator(`.dialkit-slider-${side}`).boundingBox();
    const mark = row.locator('.dialkit-slider-default');
    const box = await mark.boundingBox();
    const centre = box.x + box.width / 2;
    const at = dotCentre(trackBox, fraction);
    assert.equal(await row.locator('.dialkit-slider-handle[data-at-default]').count(), onDefault ? 1 : 0, `${name}: ${label} is ${onDefault ? 'on' : 'off'} its default`);
    assert.ok(centre > text.x && centre < text.x + text.width, `${name}: ${label}'s default lies within its ${side} (${centre} in ${text.x}–${text.x + text.width})`);
    assert.equal(await mark.evaluate((el) => getComputedStyle(el).visibility), 'visible', `${name}: ${label}'s dot is shown`);
    assert.ok(box.width > 0 && box.height > 0, `${name}: ${label}'s dot has a size`);
    assert.ok(Math.abs(centre - at) < 1.5, `${name}: ${label}'s dot stays at the default: ${centre} vs ${at}`);
    assert.ok(box.y >= text.y + text.height, `${name}: ${label}'s dot sits below the ${side} text (${box.y} vs ${text.y + text.height})`);
    assert.ok(box.y + box.height <= trackBox.y + trackBox.height + 0.5, `${name}: ${label}'s dot stays inside the track`);
    if (onDefault) {
      const handle = row.locator('.dialkit-slider-handle');
      await until(async () => Number(await handle.evaluate((el) => getComputedStyle(el).opacity)) < 0.3, `${name}: on its default under the label, ${label}'s handle is dimmed, so the dot is what shows the default`);
    }
  }
  // A default at the track's start, left of the label, is clear of the text: its dot keeps its place on the middle.
  const floor = panel.getByRole('slider', { name: '下限', exact: true });
  const floorBox = await floor.boundingBox();
  const floorDot = await floor.locator('.dialkit-slider-default').boundingBox();
  const floorText = await floor.locator('.dialkit-slider-label').boundingBox();
  assert.ok(floorDot.x + floorDot.width <= floorText.x, `${name}: 下限's default (its start) is left of its label`);
  assert.ok(Math.abs(floorDot.y + floorDot.height / 2 - (floorBox.y + floorBox.height / 2)) < 1, `${name}: clear of the text at the track's start, 下限's dot stays on the middle`);

  // 2. The detent: drag right across the default one pixel at a time with a real pointer. The value climbs, holds
  // at exactly 40 for about DEFAULT_DETENT_PX pixels of travel, then carries on without a jump and reaches 100.
  const y = track.y + track.height / 2;
  const at = (fraction) => track.x + fraction * track.width;
  await page.mouse.move(at(0.2), y);
  await page.mouse.down();
  // Past the 3px that still count as a click, so every reading below is a drag.
  await page.mouse.move(at(0.2) + 4, y);
  const readings = [];
  for (let x = Math.round(at(0.2)) + 5; x <= Math.round(at(0.6)); x++) {
    await page.mouse.move(x, y);
    readings.push((await values()).size);
  }
  const first = readings.indexOf(40);
  const last = readings.lastIndexOf(40);
  assert.ok(first > 0, `${name}: the drag reaches the default`);
  assert.ok(readings.slice(first, last + 1).every((v) => v === 40), `${name}: the hold is one unbroken stretch`);
  // The detent's span, plus up to one step's width of pixels on either side that round to 40 anyway.
  const held = last - first + 1;
  const stepPx = Math.ceil(track.width / 100);
  assert.ok(held >= DEFAULT_DETENT_PX - 1 && held <= DEFAULT_DETENT_PX + 2 * stepPx + 1, `${name}: the value holds at the default for ~${DEFAULT_DETENT_PX}px of travel, held ${held}`);
  assert.ok(readings.slice(0, first).every((v, i, a) => v < 40 && (i === 0 || v >= a[i - 1])), `${name}: below the default the value climbs`);
  const after = readings.slice(last + 1);
  assert.ok(after.length > 10 && after.every((v, i, a) => v > 40 && (i === 0 || v >= a[i - 1])), `${name}: past the detent the drag carries on`);
  assert.ok(after[0] - 40 <= 2, `${name}: and leaves the default without a jump (first value past it: ${after[0]})`);
  assert.ok(Math.abs(readings.at(-1) - 60) <= 3, `${name}: the track still follows the pointer (at 60% the value is ${readings.at(-1)})`);
  await page.mouse.move(at(1) + 4, y, { steps: 8 });
  assert.equal((await values()).size, 100, `${name}: the detent never keeps a drag from the end of the track`);
  // Back down across it from the other side: the same hold, then all the way to the start.
  const back = [];
  for (let x = Math.round(at(0.5)); x >= Math.round(at(0.3)); x--) {
    await page.mouse.move(x, y);
    back.push((await values()).size);
  }
  const heldBack = back.filter((v) => v === 40).length;
  assert.ok(heldBack >= DEFAULT_DETENT_PX - 1 && heldBack <= DEFAULT_DETENT_PX + 2 * stepPx + 1, `${name}: the detent holds from above too, held ${heldBack}`);
  await page.mouse.move(at(0) - 4, y, { steps: 8 });
  assert.equal((await values()).size, 0, `${name}: and the start of the track is reachable`);

  // 3. Releasing inside the detent leaves the default exactly, and it is kept in the file.
  await page.mouse.move(at(0.4) + 2, y, { steps: 12 });
  await page.mouse.up();
  assert.equal((await values()).size, 40, `${name}: released inside the detent, the value is the default`);
  await until(() => subjectFile(subject).values.size === 40, `${name}: the default reached by a drag is kept in the file`);
  const handle = slider.locator('.dialkit-slider-handle');
  await until(async () => (await handle.getAttribute('data-at-default')) !== null, `${name}: on its default, the handle is marked`);
  const handleBox = await handle.boundingBox();
  assert.ok(Math.abs(handleBox.x + handleBox.width / 2 - expected) < 1, `${name}: on its default, the handle is centred on the dot`);

  // 4. Keys and typed values have no detent: they step straight through the default.
  await setValue('size', 38);
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  assert.equal((await values()).size, 41, `${name}: arrow keys step through the default without stopping`);
  await page.keyboard.press('Enter');
  const input = panel.getByRole('textbox', { name: 'Size value', exact: true });
  await input.fill('39');
  await input.press('Enter');
  assert.equal((await values()).size, 39, `${name}: a typed value next to the default is kept as typed`);

  // 5. Reset buttons: one on every control without a track that is off its default, none on one at its default.
  for (const label of Object.keys(RESETTABLE)) {
    assert.equal(await reset(label).count(), 1, `${name}: ${label} is off its default and has a reset button`);
  }
  assert.equal(await reset('Outline').count(), 0, `${name}: Outline is at its default and has no reset button`);
  // Going off the default brings the button; coming back takes it away.
  await panel.getByText('Outline', { exact: true }).click();
  assert.equal((await values()).outline, true);
  await until(async () => (await reset('Outline').count()) === 1, `${name}: changing Outline brings its reset button`);
  await panel.getByText('Outline', { exact: true }).click();
  await until(async () => (await reset('Outline').count()) === 0, `${name}: back at its default by hand, the button goes`);

  // 6. Clicking reset sets the default, through the ordinary change path, and the button goes.
  for (const [label, key] of Object.entries(RESETTABLE)) {
    await reset(label).click();
    await until(async () => (await reset(label).count()) === 0, `${name}: ${label}'s reset button goes once it is at its default`);
    const now = (await values())[key];
    if (key in DEFAULTS) assert.deepEqual(now, DEFAULTS[key], `${name}: reset puts ${label} back to its default`);
  }
  const cover = (await values()).cover;
  assert.match(cover, /%23888/, `${name}: an image control resets to its first option, its default`);
  await until(() => {
    const file = subjectFile(subject).values;
    return Object.entries(DEFAULTS).every(([key, value]) => JSON.stringify(file[key]) === JSON.stringify(key === 'size' ? 39 : value)) && file.cover === cover;
  }, `${name}: the reset values are kept in the Subject file`);
}

/** A press in the stage is outside a sidebar popup, even on blank space (issue #130). */
async function checkStagePress(page, stage) {
  const swatch = page.getByRole('button', { name: 'Pick accent color' });
  const picker = page.getByRole('dialog', { name: 'Accent color picker' });
  await swatch.click();
  await picker.waitFor();
  const box = await stage.owner().boundingBox();
  const blank = { x: box.x + box.width / 4, y: box.y + box.height / 2 };
  await page.mouse.move(blank.x, blank.y);
  await page.mouse.down();
  assert.equal(await picker.isVisible(), false, 'the first press on blank stage space closes the color picker before release');
  await page.mouse.up();

  await swatch.click();
  await picker.getByRole('textbox', { name: 'CSS color' }).fill('#123456');
  const caption = stage.getByRole('textbox', { name: 'Caption' });
  await caption.click();
  assert.equal(await picker.isVisible(), false, 'clicking a stage input closes the picker');
  await page.keyboard.type('Hello');
  assert.equal(await caption.inputValue(), 'Hello', 'the stage input keeps focus');
  assert.equal(await page.getByRole('textbox', { name: 'Accent color value' }).inputValue(), '#123456', 'closing keeps the CSS color edit');

  const image = page.getByRole('dialog', { name: 'Cover image picker' });
  await page.getByRole('button', { name: /^Choose cover image/ }).click();
  await image.waitFor();
  await stage.getByRole('button', { name: 'Run' }).click();
  assert.equal(await image.isVisible(), false, 'the picker closes even when the page stops propagation at the window');
  assert.equal(await stage.locator('#runs').innerText(), '1', 'the page gets exactly one trusted click');

  // Leave a picker open as the stage reloads. The new sidebar must follow the new document.
  await swatch.click();
  await picker.waitFor();
  await Promise.all([
    page.waitForEvent('framenavigated', frame => frame !== page.mainFrame()),
    stage.owner().evaluate(iframe => iframe.contentWindow.location.reload()),
  ]);
  await stage.locator('#size').waitFor();
  const shape = page.getByRole('button', { name: /^Shape/ });
  // Hold the host's first animation frame so the press reliably precedes keyboard setup.
  await shape.focus();
  const resume = await page.evaluateHandle(() => {
    const request = window.requestAnimationFrame;
    const cancel = window.cancelAnimationFrame;
    const pending = new Map();
    let id = 0;
    window.requestAnimationFrame = callback => { pending.set(--id, callback); return id; };
    window.cancelAnimationFrame = handle => handle < 0 ? pending.delete(handle) : cancel.call(window, handle);
    return () => {
      window.requestAnimationFrame = request;
      window.cancelAnimationFrame = cancel;
      for (const callback of pending.values()) requestAnimationFrame(callback);
    };
  });
  try {
    await page.keyboard.press('ArrowDown');
    assert.equal(await shape.getAttribute('aria-expanded'), 'true');
    const options = page.locator('.dialkit-select-dropdown');
    await until(async () => await options.count() === 1, 'the portal mounted before the first frame');
    await page.mouse.click(blank.x, blank.y);
    await until(async () => await shape.getAttribute('aria-expanded') === 'false', 'an immediate press closes the dropdown');
    assert.ok(await options.evaluateAll(items => items.every(el => el.inert && el.getAttribute('aria-hidden') === 'true')),
      'an exiting dropdown is neither interactive nor accessible');
  } finally {
    await resume.evaluate(run => run());
    await resume.dispose();
  }
  await page.locator('.dialkit-select-dropdown').waitFor({ state: 'detached' });
  assert.ok(await stage.owner().evaluate(frame => document.activeElement === frame), 'the first press left focus in the stage');

  await shape.press('ArrowDown');
  const list = page.getByRole('listbox', { name: 'Shape' });
  await list.waitFor();
  await caption.click();
  await until(async () => !(await list.isVisible()), 'the dropdown closes on a press in the reloaded stage');
  await page.keyboard.type('After reload');
  assert.equal(await caption.inputValue(), 'After reload', 'closing the dropdown leaves focus in the stage');
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('request', request => {
    if (/^https?:/.test(request.url()) && !request.url().startsWith(origin + '/')) errors.push(request.url());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto(`${origin}/theme.html`);
  for (const weight of [400, 500, 600]) {
    const loaded = await page.evaluate(async weight => {
      const faces = await document.fonts.load(`${weight} 12px "Chakra Petch"`);
      return faces.some(face => face.weight === String(weight) && face.status === 'loaded');
    }, weight);
    assert.ok(loaded, `Vite serves the source theme's Chakra Petch ${weight}`);
  }

  // React, in the workbench sidebar.
  await page.goto(`${origin}/__dialstudio`);
  const stage = page.frameLocator('iframe[data-dialstudio-stage]');
  await stage.locator('#size').waitFor();
  const frame = () => page.frames().find((f) => f !== page.mainFrame());
  await check({
    name: 'React',
    page,
    panel: page.locator('[data-dialstudio-sidebar]'),
    store: (fn, arg) => frame().evaluate(fn, arg),
    subject: 'card',
  });
  await checkStagePress(page, stage);

  // Vanilla, its own floating panel on the page.
  await page.goto(`${origin}/vanilla.html`);
  await page.locator('.dialkit-root').getByRole('slider', { name: 'Size', exact: true }).waitFor();
  await check({
    name: 'vanilla',
    page,
    panel: page.locator('.dialkit-root'),
    store: (fn, arg) => page.evaluate(fn, arg),
    subject: 'vcard',
  });

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Stage presses dismiss sidebar pickers and dropdowns without losing page clicks, focus or color edits.');
  console.log('Default marker: dot at the default, detent on drag (held, crossed, ends reachable, exact on release), none for keys or typing, reset buttons shown off default only, resets kept in the file — React and vanilla passed');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
