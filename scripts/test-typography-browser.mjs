// Real controls in a network-disabled document, at four device pixels per CSS pixel.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const { PNG } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle');
const scale = 4;
const production = readFileSync('dist/production/styles.css', 'utf8');
assert.equal(production, '');
assert.equal(readFileSync('dist/styles.css', 'utf8'), readFileSync('dist/vanilla/styles.css', 'utf8'));

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ offline: true, deviceScaleFactor: scale, viewport: { width: 400, height: 320 } });
  const requests = [];
  page.on('request', request => requests.push(request.url()));
  await page.setContent('<html lang="zh-CN"><body class="dialkit-root" style="width:300px"><main></main></body></html>');
  await page.addStyleTag({ path: 'dist/vanilla/styles.css' });
  await page.addScriptTag({ path: 'dist/vanilla/browser.global.js' });
  await page.evaluate(() => {
    const host = document.querySelector('main');
    const label = '距离随机';
    const props = { label, options: [{ label, value: 'a' }], value: 'a', onChange() {} };
    DialKit.mountSegmentedControl(host, props);
    DialKit.mountSlider(host, { label, value: 0.85, onChange() {} });
    DialKit.mountSelectControl(host, props);
  });
  // Isolate the ink without changing the controls' geometry or font metrics.
  await page.addStyleTag({ content: `
    * { color: white !important; background: black !important; transition: none !important; caret-color: transparent }
    .dialkit-slider-handle, .dialkit-slider-hashmarks { visibility: hidden }
  ` });
  for (const weight of [400, 500, 600]) {
    const widths = await page.evaluate(async weight => {
      const font = `${weight} 12px "Chakra Petch"`;
      const faces = await document.fonts.load(font, '0123456789');
      if (!faces.some(face => face.weight === String(weight) && face.status === 'loaded')) throw Error(`Missing ${font}`);
      const span = document.createElement('span');
      span.style.font = font;
      document.body.append(span);
      function measure(samples) {
        return samples.map(sample => {
          span.textContent = sample;
          return span.getBoundingClientRect().width;
        });
      }
      const proportional = measure(['0', '1']);
      span.style.fontVariantNumeric = 'tabular-nums';
      const digits = measure([...'0123456789']);
      const integers = measure(['111', '888']);
      const decimals = measure(['0.11', '0.77', '0.85']);
      const signed = measure(['-1,111', '-8,888']);
      span.remove();
      return { proportional, digits, integers, decimals, signed };
    }, weight);
    const { proportional, ...tabular } = widths;
    assert.ok(proportional[1] > 0 && proportional[1] < proportional[0], `weight ${weight}: ${proportional}`);
    for (const [group, samples] of Object.entries(tabular)) {
      assert.ok(samples[0] > 0 && new Set(samples).size === 1, `weight ${weight} ${group}: ${samples}`);
    }
  }
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.evaluate(() => document.fonts.size), 3);
  async function ink(selector, row = selector) {
    if (selector === '.dialkit-slider-value' || selector === '.dialkit-slider-input') {
      assert.equal(await page.locator(selector).evaluate(el => getComputedStyle(el).fontVariantNumeric), 'tabular-nums');
    }
    const text = await page.locator(selector).boundingBox();
    const box = await page.locator(row).boundingBox();
    const clip = { x: Math.floor(text.x), y: box.y, width: Math.ceil(text.width), height: box.height };
    const { data, width, height } = PNG.sync.read(await page.screenshot({ clip }));
    let top = height, bottom = -1;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 60) continue;
      const y = Math.floor(i / 4 / width);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    assert.ok(bottom > top && top > 0 && bottom < height - 1, `${selector} visible and unclipped`);
    const offset = (top + bottom + 1 - height) / (2 * scale);
    assert.ok(Math.abs(offset) <= 0.25, `${selector} ink offset ${offset}px`);
  }
  await ink('.dialkit-segmented-button');
  await ink('.dialkit-slider-label', '.dialkit-slider');
  await ink('.dialkit-slider-value', '.dialkit-slider');
  await page.getByRole('slider').press('Enter');
  await page.keyboard.press('End');
  await ink('.dialkit-slider-input', '.dialkit-slider');
  await page.keyboard.press('Escape');
  await ink('.dialkit-select-label', '.dialkit-select-trigger');
  await ink('.dialkit-select-value', '.dialkit-select-trigger');
  const gap = await page.locator('.dialkit-select-value').evaluate(value => {
    const range = document.createRange();
    range.selectNodeContents(value);
    return value.nextElementSibling.getBoundingClientRect().left - range.getBoundingClientRect().right;
  });
  assert.equal(gap, 8, 'only the inline gap separates option text and chevron');
  await page.locator('.dialkit-select-trigger').click();
  await ink('.dialkit-select-option');
  assert.deepEqual(requests, [], 'no font or other network requests');
  console.log('Offline Chakra Petch, aligned numeric and Chinese ink, and Select spacing passed.');
} finally {
  await browser.close();
}
