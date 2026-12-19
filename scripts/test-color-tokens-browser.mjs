// Run after npm run build. Color tokens (Ticket #23). A Vite page (scripts/fixtures/color-tokens) has color variables
// on its root (`--brand`, `--ink`, `--paper` inside @media) plus a length (`--space`) and one of Dialstudio's own
// (`--dial-fake`); its Subject has a color `tint` that offers the page's tokens and a color `accent` whose config names
// `--ink` only. Driven headlessly twice: the React sidebar in the workbench (/__dialstudio, the page in the stage
// iframe) and the vanilla floating panel on vanilla.html. Checks: the picker lists the colors among the root's
// variables with names visible above the picker on hover and keyboard focus. Choosing one keeps `var(--name)` in the
// Subject file and hands it to the component as is; changing the token's value on the page changes the control and the
// page; a new color is still picked as before; the reset button and a reload work with a reference; the token list is
// mirrored into the file for the command line. Then plain.html, a page without color variables: only the picker.
// Both renderers also exercise the OKLCH picker (#128), with the same page and its live tokens.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { dialstudio } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'color-tokens-'));
fs.cpSync(path.join(root, 'scripts/fixtures/color-tokens'), project, { recursive: true });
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

const BRAND = 'rgb(37, 99, 235)';
const GREEN = 'rgb(16, 185, 129)';

async function checkTooltip(page, expected) {
  const tip = page.locator('[role="tooltip"]');
  await until(() => tip.evaluateAll(([el], text) => {
    return el?.textContent === text && el.checkVisibility({ visibilityProperty: true }) && getComputedStyle(el).opacity === '1';
  }, expected), `the tooltip shows ${expected}`);
  const hit = await tip.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    const center = () => document.elementFromPoint(x + width / 2, y + height / 2);
    const overPicker = !!center()?.closest('[role="dialog"]');
    const fits = x >= 0 && y >= 0 && x + width <= innerWidth && y + height <= innerHeight
      && el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight;
    // Enable hit testing only for the probe. An opaque tooltip can still be behind the picker's top layer.
    el.style.pointerEvents = 'auto';
    try {
      return { overPicker, onTop: center() === el, fits };
    } finally {
      el.style.removeProperty('pointer-events');
    }
  });
  assert.equal(hit.overPicker, true, `${expected}: the tooltip overlaps the picker and lets pointer events through`);
  assert.equal(hit.onTop, true, `${expected}: the tooltip paints above the picker`);
  assert.equal(hit.fits, true, `${expected}: the whole name fits in the viewport`);
}

async function checkTooltipHidden(page) {
  await until(() => page.evaluate(() => {
    return !document.querySelector('[role="tooltip"]')?.checkVisibility({ opacityProperty: true });
  }), 'the tooltip goes away');
}

function addTokenRows(count = 18) {
  for (let i = 0; i < count; i++) document.documentElement.style.setProperty(`--shade-${i}`, '#ace');
}

/** Compare a painted track or color sample with the CSS color drawn by the browser. */
async function checkPreview(target, color, points) {
  const png = await target.screenshot();
  const difference = await target.evaluate(async (_, { png, color, points }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    const samples = points ?? [[Math.floor(image.width / 2), Math.floor(image.height / 2), '#fff']];
    return Math.max(...samples.map(([x, y, base]) => {
      ctx.drawImage(image, x, y, 1, 1, 0, 0, 1, 1);
      ctx.fillStyle = base;
      ctx.fillRect(1, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(1, 0, 1, 1);
      const rgb = ctx.getImageData(0, 0, 2, 1).data;
      return Math.max(...[0, 1, 2].map(i => Math.abs(rgb[i] - rgb[i + 4])));
    }));
  }, { png: png.toString('base64'), color, points });
  assert.ok(difference < 10, `preview shows ${color} (largest byte difference ${difference})`);
}

/** The picker edits absolute OKLCH channels, even when the result leaves the display gamut (#128). */
async function checkOklch({ name, picker, out, page, inPage, subject }) {
  const css = picker.getByRole('textbox', { name: 'CSS color' });
  const slider = (name) => picker.getByRole('slider', { name, exact: true });
  const number = (channel) => picker.getByRole('spinbutton', { name: `${channel} value` });
  const channels = ['Lightness', 'Chroma', 'Hue', 'Opacity'];
  const shown = () => picker.getByRole('spinbutton').evaluateAll(fields => fields.map(field => field.value + field.parentElement.innerText.trim()));
  const format = (label) => picker.getByRole('radio', { name: label });
  const brand = picker.getByRole('button', { name: '--brand' });
  const layout = () => Promise.all([picker.boundingBox(), css.boundingBox(), brand.boundingBox()]);
  for (const [height, gap] of [['32px', '10px'], ['', '']]) {
    await picker.evaluate((el, [height, gap]) => {
      el.style.setProperty('--dial-row-height', height);
      el.style.setProperty('--dial-row-gap', gap);
    }, [height, gap]);
    await format('Hex').click();
    const hex = await layout();
    for (const label of ['OKLCH', 'Display P3']) {
      await format(label).click();
      assert.deepEqual(await layout(), hex, `${name}: ${label} keeps the picker, CSS field and tokens in place`);
    }
  }

  await css.fill('oklch(1 0 0)');
  await css.press('Enter');
  // A new decimal digit must not move the right end of a track under the pointer.
  const light = await slider('Lightness').boundingBox();
  assert.ok(light.width >= (await css.boundingBox()).width * 2 / 3, `${name}: the slider gets at least two thirds of the row`);
  const moveLeft = dx => page.mouse.move(light.x + light.width - dx, light.y + light.height / 2);
  await moveLeft(7);
  await page.mouse.down();
  let previous = 1;
  for (let dx = 8; dx <= 18; dx++) {
    await moveLeft(dx);
    const value = Number(await slider('Lightness').inputValue());
    assert.ok(value < previous, `${name}: dragging left from white lowers lightness (${previous} → ${value})`);
    previous = value;
  }
  await page.mouse.up();
  await css.fill('oklch(0.9043 0.0842 77.47 / 0.65)');
  await css.press('Enter');
  const widths = await picker.getByRole('slider').evaluateAll(sliders => sliders.map(el => el.clientWidth));
  assert.equal(new Set(widths).size, 1, `${name}: the tracks align across different channel lengths`);
  assert.ok(await picker.getByRole('spinbutton').evaluateAll(fields => fields.every(el => el.scrollWidth <= el.clientWidth)),
    `${name}: the compact readings fit`);
  // At the default spacing, inspect both checkerboard colors near opposite corners of the 96px sample.
  const tabs = await picker.getByRole('radiogroup', { name: 'Color format' }).boundingBox();
  const popup = await picker.boundingBox();
  const left = tabs.x - popup.x;
  const top = tabs.y + tabs.height + 6 - popup.y;
  const sample = (color) => checkPreview(picker, color, [[left + 2, top + 2, '#aaa'], [left + tabs.width - 8, top + 94, '#eee']]);
  await sample('oklch(0.9043 0.0842 77.47 / 0.65)');
  assert.deepEqual(await shown(), ['0.904', '0.084', '77°', '65%'], `${name}: compact channel readings`);
  assert.equal(await slider('Hue').getAttribute('aria-valuetext'), '77 degrees');
  assert.equal(await slider('Opacity').getAttribute('aria-valuetext'), '65 percent');
  const precise = ['0.9043', '0.0842', '77.47', '0.65'];
  for (const [i, channel] of channels.entries()) {
    await number(channel).click();
    assert.equal(await number(channel).inputValue(), precise[i], `${name}: ${channel} opens at full precision`);
    assert.ok(await number(channel).evaluate(el => el.scrollWidth <= el.clientWidth), `${name}: the focused ${channel} value fits`);
    await number(channel).press('Tab');
    assert.equal(await css.inputValue(), 'oklch(0.9043 0.0842 77.47 / 0.65)', `${name}: inspecting ${channel} preserves the CSS`);
  }
  await number('Hue').click();
  await number('Hue').press('ArrowDown');
  assert.equal(await number('Hue').inputValue(), '76', `${name}: the number steps down from the displayed 77 degrees`);
  await number('Hue').press('Escape');
  for (const label of ['L', 'C', 'H', 'A']) {
    assert.ok(await picker.getByText(label, { exact: true }).isVisible(), `${name}: visible ${label} label`);
  }
  for (const [channel, key, expected] of [
    ['Lightness', 'ArrowLeft', 'oklch(0.903 0.0842 77.47 / 0.65)'],
    ['Chroma', 'ArrowRight', 'oklch(0.903 0.085 77.47 / 0.65)'],
    ['Hue', 'ArrowRight', 'oklch(0.903 0.085 78 / 0.65)'],
    ['Opacity', 'ArrowLeft', 'oklch(0.903 0.085 78 / 0.64)'],
    ['Lightness', 'End', 'oklch(1 0.085 78 / 0.64)'],
    ['Chroma', 'End', 'oklch(1 0.4 78 / 0.64)'],
    ['Hue', 'Shift+ArrowRight', 'oklch(1 0.4 88 / 0.64)'],
    ['Opacity', 'Home', 'oklch(1 0.4 88 / 0)'],
  ]) {
    assert.ok(await slider(channel).isVisible(), `${name}: ${channel} has its own slider`);
    await slider(channel).press(key);
    assert.equal(await css.inputValue(), expected, `${name}: only ${channel} changes`);
    await until(async () => (await out()).tint === expected, `${name}: the page gets the ${channel} edit`);
  }
  await sample('transparent');
  const values = ['0.6123', '0.1432', '215.45', '0.3021'];
  await picker.getByRole('radio', { name: 'OKLCH' }).press('Tab');
  for (const [i, channel] of channels.entries()) {
    assert.ok(await slider(channel).evaluate(el => el.matches(':focus')), `${name}: Tab reaches ${channel}`);
    await slider(channel).press('Enter');
    assert.ok(await number(channel).evaluate(el => el.matches(':focus')), `${name}: Enter edits ${channel}`);
    await number(channel).fill(values[i]);
    await number(channel).press('Enter');
    await slider(channel).press('Tab');
  }
  const readings = ['0.612', '0.143', '215°', '30%'];
  assert.deepEqual(await shown(), readings);
  assert.equal(await css.inputValue(), 'oklch(0.6123 0.1432 215.45 / 0.3021)');
  await sample('oklch(0.6123 0.1432 215.45 / 0.3021)');
  await number('Hue').fill('90');
  await number('Hue').press('Escape');
  assert.deepEqual(await shown(), readings, `${name}: Escape discards the number and keeps the picker open`);
  await number('Chroma').click();
  await number('Chroma').press('ArrowUp');
  await number('Chroma').press('Tab');
  assert.equal(await css.inputValue(), 'oklch(0.6123 0.144 215.45 / 0.3021)', `${name}: the number uses the channel step`);

  await css.fill('oklch(0.7 0.08 145 / 0.65)');
  await css.press('Enter');
  await checkPreview(slider('Lightness'), 'oklch(0.5 0.08 145)');
  await checkPreview(slider('Chroma'), 'oklch(0.7 0.2 145)');
  await checkPreview(slider('Hue'), 'oklch(0.7 0.08 180)');
  const box = await slider('Hue').boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, y, { steps: 6 });
  await page.mouse.up();
  const h = Number(await slider('Hue').inputValue());
  assert.ok(h > 280 && h < 320, `${name}: the drag reaches the violet part of the hue track`);
  assert.ok(Number.isInteger(h), `${name}: dragging hue picks a whole degree`);
  assert.equal(await css.inputValue(), `oklch(0.7 0.08 ${h} / 0.65)`);
  if (name === 'React') {
    const undo = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
    await page.keyboard.press(undo);
    await until(async () => (await out()).tint === 'oklch(0.7 0.08 145 / 0.65)', 'one undo takes back the entire hue drag');
  }

  // A command can change another color mid-drag, but the user keeps the color in hand.
  await page.mouse.move(box.x + box.width * 0.25, y);
  await page.mouse.down();
  const held = await css.inputValue();
  await until(() => subjectFile(subject).values.tint === held, `${name}: first drag value reached disk`);
  dialstudio(dist('writer/cli.js'), project, 'set', `${subject}.tint`, '#33aabb', `${subject}.accent`, '#112244');
  await until(async () => (await out()).accent === '#112244', `${name}: the second color follows the command`);
  assert.equal((await out()).tint, held, `${name}: the dragged color stays in hand`);
  await page.mouse.up();
  await until(() => subjectFile(subject).values.tint === held, `${name}: the user's drag wins on disk`);

  await picker.getByRole('button', { name: '--ink' }).click();
  assert.equal(await css.inputValue(), 'var(--ink)');
  assert.deepEqual(await shown(), ['0.3', '0.05', '260°', '100%']);
  await sample('oklch(0.3 0.05 260)');
  await format('OKLCH').click();
  assert.equal(await css.inputValue(), 'var(--ink)', `${name}: reselecting the current format keeps the reference`);
  await slider('Opacity').press('ArrowRight');
  assert.equal(await css.inputValue(), 'var(--ink)', `${name}: stepping past full opacity keeps the token`);
  await inPage(() => document.documentElement.style.setProperty('--ink', 'oklch(90.43% 0 0.25turn / 75%)'));
  await until(async () => (await shown())[0] === '0.904', `${name}: the open picker follows the token`);
  assert.deepEqual(await shown(), ['0.904', '0', '90°', '75%'], `${name}: gray keeps its explicit hue`);
  await sample('oklch(0.9043 0 90 / 0.75)');
  assert.equal((await out()).tint, 'var(--ink)', `${name}: following the token keeps the reference`);
  await number('Lightness').click();
  assert.equal(await number('Lightness').inputValue(), '0.9043');
  await number('Lightness').press('Tab');
  assert.equal(await css.inputValue(), 'var(--ink)', `${name}: inspecting the full token color keeps its reference`);
  await number('Lightness').fill('0.6');
  await number('Lightness').press('Escape');
  assert.equal(await css.inputValue(), 'var(--ink)', `${name}: cancelling a number keeps the token`);
  await slider('Chroma').press('ArrowLeft');
  assert.equal(await css.inputValue(), 'var(--ink)', `${name}: stepping past zero chroma keeps the token`);
  await slider('Chroma').press('ArrowRight');
  assert.equal(await css.inputValue(), 'oklch(0.9043 0.001 90 / 0.75)', `${name}: editing uses the new hue`);

  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 240, height: 272 });
  await until(async () => (await picker.boundingBox()).width <= 240, `${name}: the picker fits the viewport`);
  assert.ok(await picker.evaluate(el => el.scrollWidth <= el.clientWidth), `${name}: no horizontal scrolling`);
  await number('Lightness').fill('0.8901');
  await number('Lightness').press('Enter');
  assert.equal(await css.inputValue(), 'oklch(0.8901 0.001 90 / 0.75)');
  await page.setViewportSize(viewport);

  // A command can supply more precision and chroma than the picker's usual drag range.
  const external = 'oklch(0.68329 0.43217 134.51 / 0.37512)';
  await css.focus();
  await until(async () => subjectFile(subject).values.tint === await css.inputValue(), `${name}: the edit reached the file`);
  dialstudio(dist('writer/cli.js'), project, 'set', `${subject}.tint`, external);
  await until(async () => (await out()).tint === external, `${name}: the page follows the command`);
  await until(async () => (await shown())[0] === '0.683', `${name}: the picker follows the command`);
  assert.equal(await css.inputValue(), external, `${name}: the focused CSS field follows the command`);
  assert.deepEqual(await shown(), ['0.683', '0.432', '135°', '38%']);
  await slider('Hue').press('ArrowRight');
  assert.equal(await css.inputValue(), 'oklch(0.68329 0.43217 136 / 0.37512)');

  for (const alpha of ['0.9999999999999999', '99.99999999999999%']) {
    await css.fill(`oklch(0.7 0.2 30 / ${alpha})`);
    await css.press('Enter');
    await slider('Opacity').press('ArrowRight');
    await number('Opacity').click();
    await number('Opacity').press('ArrowUp');
    assert.equal(await number('Opacity').inputValue(), '0.9999999999999999', `${name}: the full opacity survives the display limit`);
    assert.ok(await number('Opacity').evaluate(el => el.scrollWidth <= el.clientWidth), `${name}: the long opacity fits when editing`);
    await number('Opacity').fill('0.5');
    await number('Opacity').press('Escape');
    await slider('Hue').press('ArrowRight');
    assert.equal(await css.inputValue(), 'oklch(0.7 0.2 31 / 0.9999999999999999)');
  }

  await css.fill('oklch(90.43% 2.105e1% 0.2turn / 65%)');
  await css.press('Enter');
  assert.deepEqual(await shown(), ['0.904', '0.084', '72°', '65%']);
  await slider('Hue').press('End');
  assert.equal(await css.inputValue(), 'oklch(0.9043 0.0842 360 / 0.65)');

  // Bounded formats keep their two-dimensional field and the original hue and opacity controls.
  const plane = picker.getByRole('group', { name: /^Color field/ });
  for (const [label, pattern] of [['Display P3', /^color\(display-p3 /], ['Hex', /^#[a-f0-9]{8}$/]]) {
    await format(label).click();
    assert.ok(await plane.isVisible(), `${name}: ${label} has its field`);
    assert.deepEqual(await shown(), []);
    await plane.press('ArrowDown');
    await slider('Hue').press('ArrowRight');
    await slider('Opacity').press('ArrowLeft');
    assert.match(await css.inputValue(), pattern);
  }
  await css.fill('#0000ff');
  await css.press('Enter');
  await format('OKLCH').click();
  await format('Hex').click();
  assert.equal(await css.inputValue(), '#0000ff', `${name}: a format round trip preserves saturated blue`);

  await css.fill('#ff000080');
  await css.press('Enter');
  await format('OKLCH').click();
  assert.equal(await css.inputValue(), 'oklch(0.628 0.2577 29.23 / 0.502)');
  assert.ok(await plane.isHidden());
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Pick 主色 color' }).click();
  assert.deepEqual(await shown(), ['0.628', '0.258', '29°', '50%'], `${name}: converted values survive reopening`);
}

/** One renderer's run. `panel()` is where the controls are, `page()` evaluates in the page's document. */
async function check({ name, page, panel, popovers, inPage, subject, reload }) {
  const values = () => inPage((id) => globalThis[Symbol.for('dialkit.v2.DialStore')].getValues(id), subject);
  const out = async () => JSON.parse(await inPage(() => document.getElementById('out').textContent));
  const boxColor = () => inPage(() => getComputedStyle(document.getElementById('box')).backgroundColor);
  const row = (key) => panel().locator(`.dialkit-control[data-dial-path="${key}"]`);
  const swatch = (key) => row(key).locator('.dialkit-color-swatch');
  const picker = (label) => popovers().getByRole('dialog', { name: `${label} color picker` });
  const tokens = (label) => picker(label).getByRole('group', { name: `${label} color tokens` });
  const token = (label, tokenName) => tokens(label).getByRole('button', { name: tokenName, exact: true });
  const shownColor = (locator) => locator.evaluate((el) => el.style.getPropertyValue('--dial-color').trim());
  const open = async (key, label) => {
    await swatch(key).click();
    await picker(label).waitFor();
  };
  const close = async (label) => {
    await page.keyboard.press('Escape');
    await picker(label).waitFor({ state: 'detached' });
  };
  await swatch('tint').waitFor();

  // 1. The picker lists the page's color tokens, each a swatch named by its tooltip: only colors, never --dial-*.
  await open('tint', '主色');
  const names = await tokens('主色').getByRole('button').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label')));
  assert.deepEqual(names, ['--brand', '--ink', '--paper'], `${name}: the root's color variables, in order, and nothing else`);
  assert.equal(await shownColor(token('主色', '--brand').locator('.dialkit-color-token-swatch')), '#2563eb', `${name}: a token shows its color`);
  assert.equal(await token('主色', '--brand').getAttribute('aria-pressed'), 'false', `${name}: no token is chosen yet`);
  // The picker itself is still there.
  assert.equal(await picker('主色').getByRole('radio', { name: 'Hex' }).count(), 1, `${name}: the picker is still there`);

  // 2. Choosing a token keeps the reference, not the color.
  await token('主色', '--brand').click();
  await until(async () => (await values()).tint === 'var(--brand)', `${name}: the value is the reference`);
  assert.equal(await token('主色', '--brand').getAttribute('aria-pressed'), 'true', `${name}: the chosen token shows as chosen`);
  await until(() => subjectFile(subject).values.tint === 'var(--brand)', `${name}: the file keeps the reference`);
  await until(async () => (await out()).tint === 'var(--brand)', `${name}: the component gets the reference as is`);
  assert.equal(await boxColor(), BRAND, `${name}: and the page paints the token's color with it`);
  assert.equal(await shownColor(swatch('tint')), '#2563eb', `${name}: the row's swatch shows the token's color`);
  assert.equal(await row('tint').locator('.dialkit-color-value').inputValue(), 'var(--brand)', `${name}: the row names the reference`);
  assert.equal(await row('tint').locator('.dialkit-reset').count(), 1, `${name}: a reference off the default gets the reset button`);

  // 3. The token's value changes on the page: the control and the page follow, the file keeps the reference.
  await inPage(() => document.documentElement.style.setProperty('--brand', '#10b981'));
  await until(async () => (await boxColor()) === GREEN, `${name}: the page follows the token`);
  await until(async () => (await shownColor(swatch('tint'))) === '#10b981', `${name}: the row's swatch follows the token`);
  await until(async () => (await shownColor(token('主色', '--brand').locator('.dialkit-color-token-swatch'))) === '#10b981', `${name}: the token list follows the token`);
  assert.equal(subjectFile(subject).values.tint, 'var(--brand)', `${name}: the file still holds the reference`);
  // The names, not the values, are mirrored for the command line: a token's new value does not rewrite the file.
  await until(() => JSON.stringify(subjectFile(subject).declared?.controls?.tint?.tokens) === '["--brand","--ink","--paper"]', `${name}: every token's name is mirrored`);
  assert.deepEqual(subjectFile(subject).declared.controls.accent.tokens, ['--ink'], `${name}: the config's tokens are mirrored for its control`);
  // A theme attribute on the root switches a token: the control follows too.
  await inPage(() => document.documentElement.style.removeProperty('--brand'));
  await until(async () => (await shownColor(swatch('tint'))) === '#2563eb', `${name}: back to the style sheet's value`);
  await inPage(() => document.documentElement.setAttribute('data-theme', 'night'));
  await until(async () => (await shownColor(swatch('tint'))) === '#000080', `${name}: the control follows a theme switch on the root`);
  await inPage(() => document.documentElement.removeAttribute('data-theme'));
  await until(async () => (await shownColor(swatch('tint'))) === '#2563eb', `${name}: and back`);
  // A named color is offered in a form the picker reads.
  await inPage(() => document.documentElement.style.setProperty('--named', 'rebeccapurple'));
  await until(async () => (await shownColor(token('主色', '--named').locator('.dialkit-color-token-swatch'))) === 'rgb(102, 51, 153)', `${name}: a named color token is offered as the browser computes it`);
  await inPage(() => document.documentElement.style.removeProperty('--named'));
  await token('主色', '--named').waitFor({ state: 'detached' });

  // 4. Entering a color or moving a slider replaces the token reference with a color.
  const css = picker('主色').getByRole('textbox', { name: 'CSS color' });
  await css.fill('#123456');
  await css.press('Enter');
  await until(async () => (await values()).tint === '#123456', `${name}: a typed color is taken`);
  assert.equal(await token('主色', '--brand').getAttribute('aria-pressed'), 'false', `${name}: then no token is chosen`);
  await token('主色', '--ink').click();
  await until(async () => (await values()).tint === 'var(--ink)', `${name}: another token`);
  const hue = picker('主色').getByRole('slider', { name: 'Hue' });
  await hue.click();
  // In the token's own format (--ink is OKLCH), as a color of its own.
  await until(async () => /^oklch\(/.test((await values()).tint), `${name}: editing a token makes a color of its own (${(await values()).tint})`);
  assert.equal(await token('主色', '--ink').getAttribute('aria-pressed'), 'false', `${name}: and the token is no longer chosen`);
  // The row's text field takes a reference too.
  await close('主色');
  const field = row('tint').locator('.dialkit-color-value');
  await field.fill('var(--paper)');
  await field.press('Enter');
  await until(async () => (await values()).tint === 'var(--paper)', `${name}: a reference typed in the row is taken`);
  await field.fill('var(--nope)');
  await field.press('Enter');
  assert.equal(await field.getAttribute('aria-invalid'), 'true', `${name}: a reference to no token is refused`);
  assert.equal((await values()).tint, 'var(--paper)', `${name}: and changes nothing`);
  await field.press('Escape');

  // 5. A control that names its tokens in the config offers those only.
  await open('accent', '强调');
  assert.deepEqual(await tokens('强调').getByRole('button').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label'))), ['--ink'], `${name}: the config's tokens only`);
  await token('强调', '--ink').click();
  await until(async () => (await values()).accent === 'var(--ink)', `${name}: a config token is chosen`);
  await close('强调');

  // 6. The reset button goes back to the default color; a reference survives a reload.
  await row('tint').locator('.dialkit-reset').click();
  await until(async () => (await values()).tint === '#ff0000', `${name}: reset goes back to the default`);
  await open('tint', '主色');
  await token('主色', '--brand').click();
  await until(() => subjectFile(subject).values.tint === 'var(--brand)', `${name}: kept before the reload`);
  await close('主色');
  await reload();
  await swatch('tint').waitFor();
  await until(async () => (await values()).tint === 'var(--brand)', `${name}: after a reload the reference is back`);
  await open('tint', '主色');
  assert.equal(await token('主色', '--brand').getAttribute('aria-pressed'), 'true', `${name}: and shows as chosen`);

  // 7. Switch formats and edit OKLCH independently.
  await checkOklch({ name, picker: picker('主色'), out, page, inPage, subject });
  await picker('主色').getByRole('radio', { name: 'Hex' }).click();

  // 8. Give the picker multiple rows so a first-row tooltip has to paint over another row (#125).
  await inPage(addTokenRows);
  await token('主色', '--shade-17').waitFor();
  await token('主色', '--brand').hover();
  await checkTooltip(page, '--brand');

  // The 20px swatches are still 6px apart. Each half of a gap belongs to the nearer token.
  const { x, y, width, height } = await token('主色', '--brand').boundingBox();
  const next = await token('主色', '--ink').boundingBox();
  const below = await token('主色', '--shade-7').boundingBox();
  assert.deepEqual([width, height, next.x - x - width, below.y - y - height], [20, 20, 6, 6]);
  for (const [dx, dy, expected] of [
    [10, 22, '--brand'], [10, 24, '--shade-7'],
    [22, 10, '--brand'], [24, 10, '--ink'],
  ]) {
    await page.mouse.move(x + dx, y + dy);
    await checkTooltip(page, expected);
  }
  await page.mouse.click(x + 24, y + 10);
  await until(async () => (await values()).tint === 'var(--ink)', `${name}: a gap click selects the displayed token`);
  await token('主色', '--brand').hover();
  await checkTooltip(page, '--brand');
  await page.mouse.move(1, 1);
  await checkTooltipHidden(page);

  // Even at the minimum row spacing the hit area must leave the CSS field above the tokens alone.
  const focused = (el) => el.evaluate((node) => node === document.activeElement);
  await picker('主色').evaluate((el) => el.style.setProperty('--dial-row-gap', '0px'));
  const input = await css.boundingBox();
  await page.mouse.click(x + 10, input.y + input.height - 1);
  assert.ok(await focused(css), `${name}: the CSS field keeps its bottom edge`);

  // Tab from the CSS field to the swatches in their visual order, then back.
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('aria-label'), '--brand', `${name}: Tab reaches the first token`);
  await checkTooltip(page, '--brand');
  await page.keyboard.press('Shift+Tab');
  assert.ok(await focused(css), `${name}: Shift+Tab returns to the CSS field`);
  await checkTooltipHidden(page);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await checkTooltip(page, '--ink');
  assert.ok(await focused(token('主色', '--ink')), `${name}: the tooltip leaves focus on the token`);

  // Tab into the first row that requires scrolling. Check after the browser brings it into view.
  await page.mouse.move(1, 1);
  await inPage(addTokenRows, 140);
  await token('主色', '--shade-139').waitFor();
  const nextRow = await picker('主色').evaluate((dialog) => {
    const buttons = [...dialog.querySelectorAll('.dialkit-color-token')];
    const edge = dialog.getBoundingClientRect().bottom;
    const index = buttons.findIndex((button) => button.getBoundingClientRect().bottom > edge);
    buttons[index - 1].focus();
    return buttons[index].getAttribute('aria-label');
  });
  await page.keyboard.press('Tab');
  await until(() => picker('主色').evaluate((dialog) => dialog.scrollTop > 0), `${name}: Tab scrolls the picker`);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.ok(await focused(token('主色', nextRow)), `${name}: Tab reaches the next row`);
  await checkTooltip(page, nextRow);
  await close('主色');
  await checkTooltipHidden(page);
  assert.ok(await focused(swatch('tint')), `${name}: Escape returns focus to the swatch`);

  // The same tooltip outside the picker still fades out when the pointer leaves.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await row('tint').locator('.dialkit-reset').hover();
  const tip = page.getByRole('tooltip', { includeHidden: true });
  await until(() => tip.evaluate((el) => el.textContent === 'Reset 主色 to default' && getComputedStyle(el).opacity === '1'), `${name}: the reset hint is visible`);
  await tip.evaluate((el) => {
    el.addEventListener('transitionend', (event) => {
      if (event.propertyName === 'opacity' && getComputedStyle(el).opacity === '0') el.dataset.faded = '';
    }, { once: true });
  });
  await page.mouse.move(1, 1);
  await until(() => tip.evaluate((el) => el.hasAttribute('data-faded')), `${name}: the reset hint fades out`);

  // A panel can disappear without a pointer or keyboard event.
  await open('tint', '主色');
  await token('主色', '--brand').hover();
  await checkTooltip(page, '--brand');
  const orphaned = await picker('主色').evaluate(async (el) => {
    el.remove();
    // Check before the mouse can enter whatever was underneath the picker.
    await Promise.resolve();
    return document.querySelector('[role="tooltip"]')?.checkVisibility({ opacityProperty: true });
  });
  assert.ok(!orphaned, `${name}: removing the picker dismisses the token name`);
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  // React, in the workbench sidebar: the tokens are the stage page's, not the host's.
  await page.goto(`${origin}/__dialstudio`);
  const stage = () => page.frameLocator('iframe[data-dialstudio-stage]');
  await stage().locator('#out').waitFor();
  const frame = () => page.frames().find((f) => f !== page.mainFrame());
  await check({
    name: 'React',
    page,
    panel: () => page.locator('[data-dialstudio-sidebar]'),
    popovers: () => page.locator('body'),
    inPage: (fn, arg) => frame().evaluate(fn, arg),
    subject: 'paint',
    reload: async () => { await page.reload(); await stage().locator('#out').waitFor(); },
  });

  // Vanilla, its own floating panel on the page.
  await page.goto(`${origin}/vanilla.html`);
  await check({
    name: 'vanilla',
    page,
    panel: () => page.locator('.dialkit-root'),
    popovers: () => page.locator('body'),
    inPage: (fn, arg) => page.evaluate(fn, arg),
    subject: 'vpaint',
    reload: async () => { await page.reload(); await page.locator('#out').waitFor(); },
  });

  // A page without color variables: the picker only, as before.
  await page.goto(`${origin}/plain.html`);
  const swatch = page.locator('.dialkit-control[data-dial-path="tint"] .dialkit-color-swatch');
  await swatch.click();
  const picker = page.getByRole('dialog', { name: '主色 color picker' });
  await picker.waitFor();
  assert.equal(await picker.getByRole('group', { name: '主色 color tokens' }).count(), 0, 'no tokens: no token list');
  assert.equal(await picker.getByRole('radio', { name: 'Hex' }).count(), 1, 'no tokens: the picker is there');
  await until(() => subjectFile('ppaint').declared?.controls?.tint !== undefined, 'no tokens: the declaration is mirrored');
  assert.deepEqual(subjectFile('ppaint').declared.controls.tint.tokens, [], 'no tokens: the mirror says the page has none');

  // A long name at the window edge, with and without native popovers.
  await page.setViewportSize({ width: 230, height: 450 });
  const longName = '--backgroundColorForTheSelectedNavigationItemOnHover';
  for (const native of [true, false]) {
    await page.goto(`${origin}/vanilla.html`);
    await page.evaluate(({ longName, native }) => {
      if (!native) {
        delete HTMLElement.prototype.showPopover;
        delete HTMLElement.prototype.hidePopover;
      }
      document.documentElement.style.setProperty(longName, '#ace');
    }, { longName, native });
    await page.evaluate(addTokenRows);
    await swatch.click();
    await picker.getByRole('button', { name: longName }).hover();
    await checkTooltip(page, longName);
    await page.keyboard.press('Escape');
    await checkTooltipHidden(page);
  }

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Color tokens passed in React and vanilla. Checked token discovery, visible names on hover and Tab, gaps, dismissal, window edges, fallback without popovers, picking and editing colors, references, reset, reload and CLI data.');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
