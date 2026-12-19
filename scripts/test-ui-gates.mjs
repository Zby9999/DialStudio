import assert from 'node:assert/strict';
import { preview } from './lib/ui-preview.mjs';
import { measure, performanceGate, read, settle, throttle } from './lib/ui-metrics.mjs';
import { dragSize, sizeSlider } from './lib/studio-workbench.mjs';
import { until } from './lib/host-checks.mjs';
import { controls, keyboard, menu, select } from './lib/ui-controls.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const stage = page => page.frameLocator('[data-dialstudio-stage]:not([data-dialstudio-preview])').locator('output');

async function open(page, url, id) {
  assert.equal((await page.goto(url + '?work=' + id)).status(), 200);
  await sizeSlider(page).waitFor();
  await page.locator('[data-action=save]').waitFor();
  await settle(page);
}

async function flow(page) {
  const size = await dragSize(page, 0.76);
  await select(page).click();
  await menu(page).getByRole('option', { name: '长方形' }).click();
  await page.getByRole('checkbox').uncheck();
  await button(page, 'Motion').click();
  await page.getByRole('radio', { name: 'Physics' }).click();
  await page.getByRole('slider', { name: 'Stiffness' }).waitFor();
  await button(page, 'Hero').click();
  await until(async () => {
    const v = JSON.parse(await stage(page).innerText());
    return v.size === size && v.shape === '长方形' && !v.visible;
  }, 'Stage received the slider, Select and Toggle changes');
  await page.locator('[data-seed="8"]').click();
  await until(async () => JSON.parse(await stage(page).innerText()).pattern === 8, 'Variant changed on stage');
  await button(page, 'Collapse sidebar').click();
  await button(page, 'Expand sidebar').click();
  await sizeSlider(page).waitFor();
}

function checkFonts(fonts) {
  assert.deepEqual(fonts.map(([family, weight, status]) => [family.replaceAll('"', ''), weight, status]).sort(),
    ['400', '500', '600'].map(weight => ['Chakra Petch', weight, 'loaded']));
}

async function layout(page, url, id) {
  const cdp = await throttle(page);
  assert.equal((await page.goto(url)).status(), 200);
  const tile = page.locator('[data-work="' + id + '"]');
  await tile.waitFor();
  const before = await tile.boundingBox();
  await tile.locator('img:not([hidden])').waitFor();
  assert.deepEqual(await tile.boundingBox(), before, 'Cover moved when its picture arrived');
  await tile.click();
  await sizeSlider(page).waitFor();
  await flow(page);
  const expected = await stage(page).innerText();
  const cold = await read(page);
  const fonts = await page.evaluate(() => window.snapshot().fonts);
  checkFonts(fonts);
  console.log('layout', page.viewportSize().width, { cls: cold.cls, lcp: cold.lcp });
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, downloadThroughput: -1, uploadThroughput: -1, latency: 0,
  });
  await page.reload();
  await sizeSlider(page).waitFor();
  assert.equal(await stage(page).innerText(), expected, 'Warm-up restored the active Seed and tuning');
  await settle(page);
  await page.reload();
  await sizeSlider(page).waitFor();
  await page.locator('[data-action=save]').waitFor();
  await page.waitForFunction(() => window.metrics.firstSize && window.metrics.lcp);
  const warm = await read(page);
  const settled = await page.evaluate(() => window.snapshot());
  assert.equal(settled.work, id);
  checkFonts(settled.fonts);
  assert.deepEqual(warm.dcl, settled, 'DCL fonts, theme and selected Work');
  assert.deepEqual(warm.fcp, settled, 'First contentful paint fonts, theme and selected Work');
  assert.deepEqual(warm.frame, settled, 'First frame fonts, theme and selected Work');
  assert.equal(warm.firstSurfaces[0], id);
  assert.deepEqual(warm.firstSurfaces, await page.evaluate(() => window.surfaces()));
  assert.equal(warm.firstSize, await sizeSlider(page).getAttribute('aria-valuenow'));
  assert.deepEqual(await stage(page).evaluate(el => el.ownerDocument.defaultView.initial), [expected, expected]);
  assert.equal(await stage(page).innerText(), expected);
  console.log('loading', { fonts: settled.fonts.length, work: id, cls: warm.cls });
}

await preview(async (browser, url) => {
  async function gate(width, run, deviceScaleFactor = 1) {
    const page = await browser.newPage({ deviceScaleFactor, viewport: { width, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.setDefaultTimeout(30000);
    try {
      await page.addInitScript(measure);
      await run(page);
    } finally {
      await page.close();
      assert.deepEqual(errors, [], 'Browser errors');
    }
  }
  console.log('ADR 0005: dark only. No light/system theme switch. Sidebar starts open. Shortcuts is absent from the workbench toolbar.');
  await gate(390, page => layout(page, url, 'poster'));
  await gate(1440, page => layout(page, url, 'print'));
  await gate(1440, async page => {
    await open(page, url, 'solo');
    assert.equal(await page.locator('[data-subject]').count(), 0);
    await page.waitForFunction(() => window.metrics.lcp);
    const { firstWidth } = await read(page);
    assert.equal(firstWidth, (await page.getByRole('complementary').boundingBox()).width);
  });
  await gate(1440, async page => {
    await throttle(page, 4);
    await open(page, url, 'motion');
    await dragSize(page, 0.82);
    await dragSize(page, 0.24);
    await flow(page);
    await performanceGate(page);
  });
  for (const width of [390, 1440]) {
    await gate(width, async page => {
      await open(page, url, width === 390 ? 'small' : 'wide');
      await controls(page);
    }, 4);
  }
  await gate(1440, async page => {
    await open(page, url, 'keys');
    await keyboard(page);
  });
});
