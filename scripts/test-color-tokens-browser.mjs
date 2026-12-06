// Run after npm run build. Color tokens (Ticket #23). A Vite page (scripts/fixtures/color-tokens) has color variables
// on its root (`--brand`, `--ink`, `--paper` inside @media) plus a length (`--space`) and one of Dialstudio's own
// (`--dial-fake`); its Subject has a color `tint` that offers the page's tokens and a color `accent` whose config names
// `--ink` only. Driven headlessly twice: the React sidebar in the workbench (/__dialstudio, the page in the stage
// iframe) and the vanilla floating panel on vanilla.html. Checks: the picker lists the colors among the root's
// variables, each with its swatch and name, and nothing else; choosing one keeps the reference `var(--name)` in the
// Subject file and hands it to the component as is; changing the token's value on the page changes the control and the
// page; a new color is still picked as before; the reset button and a reload work with a reference; the token list is
// mirrored into the file for the command line. Then plain.html, a page without color variables: only the picker.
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
      { find: /^dialstudio\/vanilla\/styles\.css$/, replacement: dist('vanilla/styles.css') },
      { find: /^dialstudio\/vanilla$/, replacement: dist('vanilla/index.js') },
      { find: /^dialstudio\/styles\.css$/, replacement: dist('styles.css') },
      { find: /^dialstudio\/store$/, replacement: dist('store/index.js') },
      { find: /^dialstudio$/, replacement: dist('index.js') },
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
  const tip = token('主色', '--brand');
  assert.equal((await tip.getAttribute('title')) ?? (await tip.getAttribute('data-dial-title')), '--brand', `${name}: a token's tooltip shows its name`);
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

  // 4. A new color is still picked as before: in the CSS field, or by dragging the field, and no token is chosen then.
  const css = picker('主色').getByRole('textbox', { name: 'CSS color' });
  await css.fill('#123456');
  await css.press('Enter');
  await until(async () => (await values()).tint === '#123456', `${name}: a typed color is taken`);
  assert.equal(await token('主色', '--brand').getAttribute('aria-pressed'), 'false', `${name}: then no token is chosen`);
  await token('主色', '--ink').click();
  await until(async () => (await values()).tint === 'var(--ink)', `${name}: another token`);
  const plane = picker('主色').locator('.dialkit-color-plane');
  const box = await plane.boundingBox();
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.3);
  // In the token's own format (--ink is OKLCH), as a color of its own.
  await until(async () => /^oklch\(/.test((await values()).tint), `${name}: clicking the field from a token makes a color of its own (${(await values()).tint})`);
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
  await close('主色');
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

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Color tokens: the root\'s color variables listed with swatch and name (not lengths, not --dial-*), a chosen token kept as var(--name) and used as is, the control and page follow a changed token, own colors as before, references typed in the row, config tokens, reset and reload, the list mirrored for the command line — React and vanilla passed; a page without tokens has only the picker');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
