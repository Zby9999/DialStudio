import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { until } from './host-checks.mjs';

/** Several Works can use the same page and its source. */
export function listWorks(project, ...ids) {
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
    works: ids.map(id => ({ id, title: id, url: '/' })),
  }));
}

export async function seedCover(strip, seed) {
  const image = strip.locator('[data-seed="' + seed + '"] img[src]');
  await image.evaluate(img => img.decode());
  return image;
}

/** Read the Orbit print's paper and central dot from the actual Cover JPEG. */
export function printColors(option) {
  return option.locator('img').evaluate(async image => {
    await image.decode();
    const { naturalWidth: w, naturalHeight: h } = image;
    const ctx = new OffscreenCanvas(w, h).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const stage = document.querySelector('iframe.dialstudio-stage');
    const scale = w / stage.clientWidth;
    const { x, y } = stage.contentDocument.querySelector('canvas').getBoundingClientRect();
    const at = (x, y) => ctx.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data;
    return [at(x + 37, y + 37)[2], at(x + 240, y + 160)[1]];
  });
}

/** Every host fixture exposes Hero size as a 0–100 slider in the real sidebar. */
export const sizeSlider = page => page.getByRole('slider', { name: 'Size', exact: true });

export async function dragSize(page, fraction) {
  const slider = sizeSlider(page);
  const start = Number(await slider.getAttribute('aria-valuenow'));
  const box = await slider.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * start / 100, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * fraction, y, { steps: 9 });
  await page.mouse.up();
  const value = Number(await slider.getAttribute('aria-valuenow'));
  assert.ok(Math.abs(value - start) > 8);
  return value;
}

/** A withdrawal after a real edit prevents even the already connected
 * writer from publishing to the shared page. Verify the refusal and bytes. */
export async function checkWithdrawnSave(page, source) {
  const before = fs.readFileSync(source, 'utf8');
  const save = page.locator('button[data-action="save"]');
  await save.click({ timeout: 7000 });
  await until(async () => {
    return fs.readFileSync(source, 'utf8') !== before || await save.getAttribute('data-state') === 'failed';
  }, 'Save must reject a withdrawn Work');
  assert.equal(fs.readFileSync(source, 'utf8'), before, 'a withdrawn Work cannot update a shared source file');
  const title = await save.getAttribute('title') ?? await save.getAttribute('data-dial-title');
  assert.match(title, /Work .*no longer listed/);
}
