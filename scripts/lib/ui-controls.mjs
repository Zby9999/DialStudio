import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { read, settle } from './ui-metrics.mjs';
import { dragSize, sizeSlider } from './studio-workbench.mjs';

export const select = page => page.getByRole('button', { name: /^Shape / });
export const menu = page => page.getByRole('listbox', { name: 'Shape' });

async function bounds(el) {
  const box = await el.boundingBox();
  const { width, height } = el.page().viewportSize();
  assert.ok(box && box.width > 0 && box.height > 0 && box.x >= 0 && box.y >= 0 &&
    box.x + box.width <= width && box.y + box.height <= height, JSON.stringify(box));
  assert.ok(await el.evaluate(node => node.scrollWidth <= node.clientWidth), 'Horizontal overflow: ' + el);
  return box;
}

async function focusRing(page) {
  assert.ok(await page.evaluate(() => {
    const el = document.activeElement;
    if (!el.matches(':focus-visible')) return false;
    const ring = el.matches('input[type=checkbox]') ? el.nextElementSibling
      : el.matches('input[type=number]') ? el.closest('label') : el;
    const css = getComputedStyle(ring);
    const token = document.createElement('span').style;
    token.color = css.getPropertyValue('--dial-focus-ring').trim();
    if (!token.color || token.color === 'transparent' || token.color === css.backgroundColor) return false;
    const shadow = el.matches('input[type=number]');
    const inset = el.matches('[role=slider], [role=listbox], [aria-haspopup=listbox]');
    const offset = inset ? -2 : el.matches('[data-action], input[type=checkbox], .dialstudio-back') ? 2 : 1;
    if (!shadow && css.outlineOffset !== offset + 'px') return false;
    const edge = shadow ? 1 : Math.max(0, offset + parseFloat(css.outlineWidth));
    const r = ring.getBoundingClientRect();
    return ring.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      r.width > 0 && r.height > 0 && r.top >= edge && r.bottom + edge <= innerHeight &&
      r.left >= edge && r.right + edge <= innerWidth &&
      (el.matches('input[type=number]') ? css.boxShadow === token.color + ' 0px 0px 0px 1px'
        : css.outlineStyle === 'solid' && parseFloat(css.outlineWidth) >= 1 && css.outlineColor === token.color);
  }), 'Missing focus ring: ' + await page.evaluate(() => document.activeElement.outerHTML.slice(0, 160)));
}

export async function keyboard(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const fold = page.getByRole('button', { name: 'Variants', exact: true });
  assert.equal(await fold.evaluate(el => getComputedStyle(el).transitionDuration), '0s');
  const button = name => page.getByRole('button', { name, exact: true });
  const expected = [
    button('Back to Multiview'), page.getByRole('spinbutton'), button('Randomize'), fold,
    page.getByRole('listbox', { name: 'Seed variants' }), button('Hero'), button('Motion'),
    button('Save changes'), button('Copy prompt'), button('Collapse sidebar'), sizeSlider(page),
    select(page), page.getByRole('checkbox'), page.getByRole('slider', { name: 'Scale' }),
  ];
  const stage = page.frameLocator('iframe[title=Stage]').locator('body');
  await stage.evaluate(() => {
    window.keyboardShifts = 0;
    window.keyboardStart = performance.now();
  });
  await page.evaluate(() => {
    window.metrics.keyboardShifts = 0;
    window.metrics.keyboardStart = performance.now();
  });
  // Chrome gives the same-origin stage its own document stop, then the host controls.
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => document.activeElement.matches('iframe[title=Stage]')));
  for (const stop of expected) {
    await page.keyboard.press('Tab');
    assert.ok(await stop.evaluate(el => el === document.activeElement), 'Tab order at ' + stop);
    await focusRing(page);
    if (await select(page).evaluate(el => el === document.activeElement)) {
      await page.keyboard.press('Enter');
      await menu(page).getByRole('option', { selected: true }).waitFor();
      await page.keyboard.press('Escape');
      await menu(page).waitFor({ state: 'detached' });
      assert.ok(await select(page).evaluate(el => el === document.activeElement));
      await focusRing(page);
    }
  }
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => document.activeElement === document.body));
  const { cls, keyboardShifts } = await read(page);
  assert.equal(await stage.evaluate(() => window.keyboardShifts), 0, 'Tab or Escape moved stage content');
  assert.equal(keyboardShifts, 0, 'Tab or Escape moved the layout');
  console.log('keyboard', { stops: expected.length, cls, keyboardShifts, reducedMotion: true });
}

export async function controls(page) {
  const save = page.locator('[data-action=save]');
  const box = await bounds(save);
  assert.equal(await save.getAttribute('aria-disabled'), 'true');
  assert.equal(await save.evaluate(el => getComputedStyle(el).opacity), '0.35');
  const slider = sizeSlider(page);
  const track = await bounds(slider);
  await dragSize(page, 0.72);
  assert.deepEqual(await bounds(slider), track);
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-action=save]')).opacity === '1');
  assert.notEqual(await save.getAttribute('aria-disabled'), 'true');
  assert.deepEqual(await bounds(save), box);
  const trigger = select(page);
  const original = await bounds(trigger);
  const motion = page.locator('[data-subject=motion]');
  async function colors(background, text) {
    const { actual, tokens } = await motion.evaluate((node, names) => {
      const css = getComputedStyle(node);
      const probe = document.createElement('span');
      node.append(probe);
      const tokens = names.map(name => {
        probe.style.color = 'var(--dial-' + name + ')';
        return getComputedStyle(probe).color;
      });
      probe.remove();
      return { actual: [css.backgroundColor, css.color], tokens };
    }, [background, text]);
    assert.deepEqual(actual, tokens);
    return actual;
  }
  const rest = await colors('surface', 'text-secondary');
  await motion.hover();
  const hover = await colors('surface-hover', 'text-primary');
  await motion.click();
  assert.equal(await motion.getAttribute('aria-pressed'), 'true');
  const pressed = await colors('surface-active', 'text-focus');
  await page.locator('[data-subject=hero]').click();
  await page.mouse.move(0, 0);
  await slider.focus();
  await page.keyboard.press('Tab');
  assert.ok(await trigger.evaluate(el => el.matches(':focus-visible')));
  await focusRing(page);
  assert.deepEqual(await bounds(trigger), original);
  await trigger.click();
  await menu(page).waitFor();
  await bounds(menu(page));
  await ink(menu(page).getByRole('option', { name: '长方形' }));
  await menu(page).getByRole('option', { name: '长方形' }).click();
  await page.getByRole('button', { name: 'Shape 长方形' }).waitFor();
  assert.deepEqual(await bounds(slider), track);
  // The first edit adds a Reset button. Compare two labels with Reset present.
  const edited = await bounds(trigger);
  await trigger.click();
  await menu(page).getByRole('option', { name: '正方形' }).click();
  await page.getByRole('button', { name: 'Shape 正方形' }).waitFor();
  assert.deepEqual(await bounds(trigger), edited);
  await ink(trigger, trigger.locator('.dialkit-select-value'));
  await page.getByRole('button', { name: 'Reset Shape to default' }).click();
  assert.deepEqual(await bounds(trigger), original);
  const scale = page.getByRole('slider', { name: 'Scale', exact: true });
  const rect = await bounds(scale);
  const marker = scale.locator('.dialkit-slider-default');
  const dot = await marker.boundingBox();
  assert.ok(dot && Math.abs(dot.x + dot.width / 2 - rect.x - rect.width * 0.85) < 0.5);
  const move = x => page.mouse.move(rect.x + rect.width * x, rect.y + rect.height / 2);
  await marker.evaluate(el => {
    window.dragFrames = [];
    function sample() {
      const { x, y, width, height } = el.getBoundingClientRect();
      const covered = el.parentElement.querySelector('[data-at-default]') && !el.hasAttribute('data-under-text');
      const visible = el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true });
      window.dragFrames.push({ box: { x, y, width, height }, visible, covered: Boolean(covered) });
      window.dragFrame = requestAnimationFrame(sample);
    }
    sample();
  });
  await move(0.85);
  await page.mouse.down();
  for (const x of [0.74, 0.5, 0.1, 0.05, 0.85, 0.9, 0.99]) {
    await move(x);
    await settle(page);
    assert.deepEqual(await marker.boundingBox(), dot, 'Default marker jitter');
    assert.deepEqual(await bounds(scale), rect);
  }
  await page.mouse.up();
  const frames = await page.evaluate(() => {
    cancelAnimationFrame(window.dragFrame);
    return window.dragFrames;
  });
  assert.ok(frames.length >= 7 && frames.some(f => f.visible));
  for (const frame of frames) {
    assert.deepEqual(frame.box, dot);
    assert.equal(frame.visible, !frame.covered, 'Marker flicker');
  }
  assert.notEqual(await scale.getAttribute('aria-valuenow'), '0.85');
  const centers = await page.locator('[data-action] svg, [aria-label="Collapse sidebar"] svg').evaluateAll(icons =>
    icons.filter(icon => icon.checkVisibility()).map(icon => {
      const r = icon.getBoundingClientRect();
      return r.y + r.height / 2;
    }));
  const spread = Math.max(...centers) - Math.min(...centers);
  assert.ok(centers.length >= 3 && spread < 0.5, JSON.stringify(centers));
  await bounds(page.locator('html'));
  console.log('control-states', { width: page.viewportSize().width, spread, rest, hover, pressed });
}

// Measure the ink, not the line box. Restrict the trigger crop to the option
// text so neither its chevron nor the left-hand label affects the midpoint.
async function ink(row, text = row) {
  const { PNG } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle');
  const box = await bounds(row);
  const label = await text.boundingBox();
  const { data, width, height } = PNG.sync.read(await row.screenshot());
  const scale = height / box.height;
  let top = height, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = Math.ceil((label.x - box.x + 2) * scale); x < (label.x + label.width - box.x - 2) * scale; x++) {
      if (data[(y * width + x) * 4] < 105) continue;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const offset = (top + bottom + 1 - height) / (2 * scale);
  assert.ok(top > 0 && bottom > top && bottom < height - 1 && Math.abs(offset) < 0.5, 'Chinese ink offset ' + offset + 'px');
}
