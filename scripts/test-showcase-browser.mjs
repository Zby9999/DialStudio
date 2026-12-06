// Run after npm run build. The showcase is the example agents and people learn grouping from (#65), so its Subjects
// follow GLOSSARY.md: each Subject is one thing on the stage, each Section one direction of tuning it. Drives a
// scratch copy of the showcase in a real workbench, headless, and checks: the initials bar lists one Subject per
// thing; every control type and feature is still there; each Subject's values change its own thing on the stage and
// nothing else; the archived Subject is hidden yet applies; the stage's own text is English on every page.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { copyShowcase, serveShowcase } from './lib/showcase-server.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');

async function until(check, message, timeout = 5000) {
  const end = Date.now() + timeout;
  let last;
  for (;;) {
    try {
      last = await check();
      if (last === true) return;
    } catch (error) {
      last = error.message;
    }
    if (Date.now() > end) assert.fail(`${message} (last: ${JSON.stringify(last)})`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

let passed = 0;
async function test(name, body) {
  await body();
  passed++;
  console.log(`  ✓ ${name}`);
}

/** The Subjects of the main page, in the initials bar's order, with what each button shows. */
const SUBJECTS = [
  ['card', 'Car'],
  ['caption', 'Cap'],
  ['grid', 'G'],
  ['appearance', 'A'],
];
/** The things on the stage, one per Subject (Appearance tunes the workbench itself, not the page). */
const THINGS = ['card', 'caption', 'grid', 'backdrop'];

const copy = copyShowcase();
const served = await serveShowcase(copy);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' });
const file = (key) => JSON.parse(fs.readFileSync(path.join(copy.works, `${key}.json`), 'utf8'));
const CJK = /[　-〿㐀-鿿＀-￯]/;

try {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(`${served.origin}/__dialstudio?page=${encodeURIComponent('/?still')}`);
  await page.locator('[data-dialstudio-sidebar] .dialkit-panel').first().waitFor();
  const stage = () => page.frames().find((f) => f !== page.mainFrame());
  const bar = page.locator('[data-dialstudio-subjects]');

  await test('the initials bar has one Subject per thing on the stage; two share a first letter', async () => {
    await until(async () => (await bar.locator('[data-subject]').count()) === SUBJECTS.length, 'every Subject is in the bar');
    const shown = await bar.locator('[data-subject]').evaluateAll((buttons) => buttons.map((b) => [b.dataset.subject, b.querySelector('.dialstudio-subject-initials').textContent.trim()]));
    assert.deepEqual(shown, SUBJECTS);
  });

  await test('the old Subjects grouped by control type are gone', () => {
    for (const key of ['basics', 'motion', 'sections', 'actions', 'spacing', 'defaults', 'pairs', 'shelved']) {
      assert.ok(!fs.existsSync(path.join(copy.works, `${key}.json`)), `${key}.json is gone`);
    }
  });

  await test('every control type and feature is still shown', () => {
    const types = new Set();
    let lock = false;
    let ownRanges = false;
    let collapsed = false;
    const transitions = new Set();
    for (const key of ['card', 'caption', 'grid']) {
      const { declared, structure, defaults } = file(key);
      assert.ok(/^[\x20-\x7e]+$/.test(declared.label), `${key}: an English label`);
      assert.ok(structure.sections.length > 1, `${key}: in Sections`);
      for (const control of Object.values(declared.controls)) {
        types.add(control.type);
        if (control.type === 'pair' && control.lock !== undefined) lock = true;
        if (control.type === 'pair' && control.ranges && JSON.stringify(control.ranges[0]) !== JSON.stringify(control.ranges[1])) ownRanges = true;
      }
      for (const [name, control] of Object.entries(declared.controls)) {
        if (control.type !== 'transition') continue;
        const value = defaults[name];
        transitions.add(value.type === 'easing' ? 'easing' : 'stiffness' in value ? 'spring (physics)' : 'spring (time)');
      }
      if (structure.sections.some((s) => s.collapsed)) collapsed = true;
      for (const section of structure.sections) assert.ok(CJK.test(section.label), `${key}: Section ${section.label} is Chinese`);
    }
    for (const type of ['slider', 'toggle', 'text', 'color', 'select', 'image', 'pair', 'transition']) {
      assert.ok(types.has(type), `a ${type} control`);
    }
    assert.deepEqual([...transitions].sort(), ['easing', 'spring (physics)', 'spring (time)'], 'both spring forms and an easing curve');
    assert.ok(lock, 'a pair with a lock');
    assert.ok(ownRanges, 'a position: a pair whose values have their own ranges');
    assert.ok(collapsed, 'a Section that starts collapsed');
    const { structure, declared } = file('backdrop');
    assert.equal(structure.archived, true, 'the archived Subject');
    assert.equal(declared.label, 'Backdrop');
  });

  await test('a lone button on Card and a button group on Grid, in the sidebar', async () => {
    const sidebar = page.locator('[data-dialstudio-sidebar]');
    await bar.locator('[data-subject="card"]').click();
    await sidebar.getByRole('button', { name: '翻面', exact: true }).waitFor();
    await bar.locator('[data-subject="grid"]').click();
    for (const name of ['打乱', '反转', '随机', '复原']) await sidebar.getByRole('button', { name, exact: true }).waitFor();
    await sidebar.getByRole('button', { name: '打乱', exact: true }).click();
    await page.frameLocator('iframe[data-dialstudio-stage]').getByText('shuffle', { exact: true }).waitFor();
  });

  await test("each Subject's values change its own thing on the stage and nothing else", async () => {
    // What a thing looks like, without the things inside it.
    const look = () => stage().evaluate((things) => Object.fromEntries(things.map((key) => {
      const clone = document.querySelector(`[data-thing="${key}"]`).cloneNode(true);
      clone.querySelectorAll('[data-thing]').forEach((inner) => inner.replaceWith(document.createComment('')));
      return [key, clone.outerHTML];
    })), THINGS);
    for (const key of THINGS) {
      const before = await look();
      const changed = await stage().evaluate((key) => {
        const store = window[Symbol.for('dialkit.v2.DialStore')];
        const defaults = store.getDefaults(key);
        const off = {};
        for (const [path, value] of Object.entries(defaults)) {
          if (typeof value === 'number') off[path] = value + 1;
          else if (typeof value === 'string' && value.startsWith('#')) off[path] = '#123456';
          else if (typeof value === 'string' && value.startsWith('/images/')) off[path] = '/images/ember.svg';
          else if (typeof value === 'string' && !['square', 'circle', 'pill', '400', '500', '600', '700'].includes(value) && !value.startsWith('oklch')) off[path] = `${value}!`;
        }
        store.updateValues(key, off);
        return Object.keys(off).length;
      }, key);
      assert.ok(changed > 0, `${key}: some values changed`);
      let after;
      await until(async () => { after = await look(); return after[key] !== before[key]; }, `${key}: its thing changes`);
      for (const other of THINGS) if (other !== key) assert.equal(after[other], before[other], `${key}: ${other} stays as it was`);
      await stage().evaluate((key) => {
        const store = window[Symbol.for('dialkit.v2.DialStore')];
        store.updateValues(key, { ...store.getDefaults(key) });
      }, key);
    }
  });

  await test('the archived Backdrop is in neither the bar nor the sidebar, and its value applies', async () => {
    assert.equal(await bar.locator('[data-subject="backdrop"]').count(), 0);
    const dots = await stage().evaluate(() => getComputedStyle(document.querySelector('[data-thing="backdrop"]')).backgroundImage);
    assert.ok(dots.includes('radial-gradient'), dots);
  });

  await test('the off-defaults and back buttons switch Card, Caption and Grid together', async () => {
    const frame = page.frameLocator('iframe[data-dialstudio-stage]');
    await frame.getByRole('button', { name: 'Off defaults' }).click();
    await until(() => stage().evaluate(() => {
      const store = window[Symbol.for('dialkit.v2.DialStore')];
      return ['card', 'caption', 'grid'].every((key) => JSON.stringify(store.getValues(key)) !== JSON.stringify(store.getDefaults(key)));
    }), 'all three off their defaults');
    await frame.getByRole('button', { name: 'Back to defaults' }).click();
    await until(() => stage().evaluate(() => {
      const store = window[Symbol.for('dialkit.v2.DialStore')];
      return ['card', 'caption', 'grid'].every((key) => Object.entries(store.getDefaults(key)).every(([k, v]) => JSON.stringify(store.getValues(key)[k]) === JSON.stringify(v)));
    }), 'all three back at their defaults');
  });

  await test('no errors in the workbench (a label over its limit is one)', () => {
    assert.deepEqual(errors, []);
  });

  await test("the stage's own text is English on every showcase page", async () => {
    for (const name of ['/', '/lone.html', '/playbar.html', '/replay.html', '/tokens.html', '/tokens-bare.html', '/poster.html']) {
      const direct = await context.newPage();
      await direct.goto(`${served.origin}${name}`);
      await direct.locator('.dialkit-root').first().waitFor({ state: 'attached' });
      // The floating panel is the sidebar's stand-in: its labels are product data, Chinese by the label rule.
      const text = await direct.evaluate(() => {
        const clone = document.body.cloneNode(true);
        clone.querySelectorAll('.dialkit-root:not(.showcase-standalone .dialkit-root), [class^="dialkit-timeline"]').forEach((el) => el.remove());
        return clone.innerText;
      });
      assert.ok(!CJK.test(text), `${name}: ${JSON.stringify(text.match(new RegExp(`.{0,20}${CJK.source}.{0,20}`))?.[0])}`);
      await direct.close();
    }
  });
} finally {
  await browser.close();
  await served.close();
  fs.rmSync(copy.scratch, { recursive: true, force: true });
}
console.log(`Showcase: ${passed} checks, one Subject per thing on the stage`);
