// Run after npm run build. The workbench tunes its own look (#50): the showcase declares an "Appearance" Subject
// whose controls are the design variables of theme.css (`--dial-*` and the host page's `--dialstudio-*`). Drives a
// scratch copy of the showcase in a real workbench, headless, and checks that dragging changes the sidebar, the
// initials bar, the play bar and the stage at once; that the values are kept in
// showcase/dialstudio/ across a reload and a restart; that at its defaults the Subject changes nothing; and that
// after `npm run appearance:save` theme.css alone gives the look the Subject gave.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { copyShowcase, serveShowcase } from './lib/showcase-server.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const tsx = path.join(root, 'node_modules/tsx/dist/cli.mjs');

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

function dialstudio(copy, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args, '--root', copy.showcase], { encoding: 'utf8' });
  assert.equal(result.status, 0, `mallestudio ${args.join(' ')}: ${result.stderr}`);
}

let passed = 0;
async function test(name, body) {
  await body();
  passed++;
  console.log(`  ✓ ${name}`);
}

const copies = [];
// Software raster, as in screenshot-showcase.mjs: the GPU path antialiases rounded corners a shade differently from run
// to run, and the pictures below are compared pixel for pixel.
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu', '--disable-gpu-rasterization', '--force-color-profile=srgb'] });

/** A workbench on a fresh scratch copy of the showcase, with the Appearance Subject chosen. */
async function open(copy, { scheme = 'dark', page: stagePage } = {}) {
  const served = await serveShowcase(copy);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const query = stagePage ? `?page=${encodeURIComponent(stagePage)}` : '';
  await page.goto(`${served.origin}/__dialstudio${query}`);
  await page.locator('[data-dialstudio-sidebar] .dialkit-panel').first().waitFor();
  return { served, context, page, errors, stage: () => page.frames().find((f) => f !== page.mainFrame()) };
}

async function choose(page) {
  const button = page.locator('[data-dialstudio-subjects] [data-subject="appearance"]');
  await button.click();
  await page.locator('[data-dialstudio-sidebar]').getByRole('region', { name: 'Appearance', exact: true }).waitFor();
}

const host = (page) => page.evaluate(() => {
  const css = (el, name) => getComputedStyle(el).getPropertyValue(name);
  const sidebar = document.querySelector('[data-dialstudio-sidebar]');
  const subject = document.querySelector('.dialstudio-subject');
  const playbar = document.querySelector('[data-dialstudio-playbar]');
  return {
    // 侧栏宽度 is the sidebar without the initials rail, which widens it by its own width and the gap.
    sidebarWidth: (sidebar.getBoundingClientRect().width - ((rail) => rail ? rail.getBoundingClientRect().width + (parseFloat(getComputedStyle(rail.parentElement).columnGap) || 0) : 0)(sidebar.querySelector('.dialstudio-subjects'))),
    sidebarBg: css(sidebar, 'background-color'),
    subjectHeight: subject?.getBoundingClientRect().height,
    playbarHeight: playbar.hidden ? null : playbar.getBoundingClientRect().height,
    surround: css(document.body, 'background-color'),
    stageBg: css(document.querySelector('.dialstudio-stage-area'), 'background-color'),
    rowHeight: css(sidebar.querySelector('.dialkit-root'), '--dial-row-height').trim(),
    numeric: css(sidebar.querySelector('.dialkit-root'), '--dial-font-numeric').trim(),
    font: css(sidebar.querySelector('.dialkit-root'), '--dial-font-ui').trim(),
  };
});

/** The look with the Subject's stylesheets taken out of both documents, then put back. */
async function withoutOverrides(page, stage, body) {
  const take = () => {
    const style = document.getElementById('dialstudio-showcase-appearance');
    if (style) {
      window.__appearance = style;
      style.remove();
    }
  };
  const put = () => {
    if (window.__appearance) document.head.append(window.__appearance);
  };
  await page.evaluate(take);
  await stage.evaluate(take);
  try {
    return await body();
  } finally {
    await page.evaluate(put);
    await stage.evaluate(put);
  }
}

/** Pixels of two PNG screenshots that differ by more than `tolerance` in a channel. Antialiasing of rounded corners
 * still moves a few channels by 1 from run to run, even in software raster; that is not a change of look. */
async function differentPixels(a, b, tolerance = 2) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(async ([a, b, tolerance]) => {
      const pixels = async (base64) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      };
      const [pa, pb] = await Promise.all([pixels(a), pixels(b)]);
      if (pa.length !== pb.length) return Infinity;
      let count = 0;
      for (let i = 0; i < pa.length; i += 4) {
        if (Math.abs(pa[i] - pb[i]) > tolerance || Math.abs(pa[i + 1] - pb[i + 1]) > tolerance || Math.abs(pa[i + 2] - pb[i + 2]) > tolerance) count++;
      }
      return count;
    }, [a.toString('base64'), b.toString('base64'), tolerance]);
  } finally {
    await page.close();
  }
}

/** A still picture of the workbench: the timeline dock stopped, no caret, no animation. */
async function still(page, stage) {
  await stage.evaluate(async () => {
    const timelines = window[Symbol.for('dialkit.v2.TimelineStore')];
    for (const timeline of timelines?.getTimelines() ?? []) {
      timelines.pause(timeline.id);
      timelines.seek(timeline.id, 1);
    }
    await document.fonts.ready;
  });
  for (const doc of [page, stage]) {
    await doc.evaluate(() => {
      if (document.getElementById('still')) return;
      const style = document.createElement('style');
      style.id = 'still';
      style.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }';
      document.head.prepend(style);
      document.activeElement?.blur?.();
    });
  }
  await page.mouse.move(0, 0);
  await page.waitForTimeout(800);
  return page.screenshot();
}

try {
  await test('the showcase has an Appearance Subject, in Sections with Chinese labels', async () => {
    const copy = copyShowcase();
    copies.push(copy);
    const { served, context, page, errors } = await open(copy);
    try {
      await choose(page);
      const sidebar = page.locator('[data-dialstudio-sidebar]');
      for (const section of ['灰阶', '字体', '字号字重', '尺寸', '圆角', '图标', '阴影与遮罩', '工作台']) {
        await sidebar.getByText(section, { exact: true }).first().waitFor();
      }
      for (const label of ['900', '界面字体', '标签字号', '侧栏宽度', '首字母钮', '播放条高', '行高', '控件圆角', '面板阴影', '四周底色']) {
        await sidebar.getByText(label, { exact: true }).first().waitFor();
      }
      assert.deepEqual(errors, [], 'no errors (a label over its limit is one)');
    } finally {
      await context.close();
      await served.close();
    }
  });

  await test('dragging a control changes the host page at once; agent changes do too', async () => {
    const copy = copyShowcase();
    copies.push(copy);
    const { served, context, page, errors } = await open(copy);
    try {
      await choose(page);
      const before = await host(page);
      assert.equal(before.sidebarWidth, 300, 'the sidebar starts at its theme.css width');
      assert.equal(before.subjectHeight, 32, 'the initials start at their theme.css size');
      assert.equal(before.rowHeight, '26px');
      await page.evaluate(() => { window.__notReloaded = true; });

      const slider = page.locator('[data-dialstudio-sidebar]').getByRole('slider', { name: '侧栏宽度', exact: true });
      await slider.scrollIntoViewIfNeeded();
      const box = await slider.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width / 2 + i * 8, box.y + box.height / 2);
      await page.mouse.up();
      await until(async () => (await host(page)).sidebarWidth > 300, 'dragging 侧栏宽度 widens the sidebar');

      dialstudio(copy, 'set', 'appearance.subjectSize', '36', 'appearance.rowHeight', '40', 'appearance.darkSurround', '#ff0000', 'appearance.slate900', '#0000ff', 'appearance.slate50', '#00ff00', 'appearance.playbarHeight', '52', 'appearance.stageBg', '#00ffff', 'appearance.fontNumeric', 'false', 'appearance.fontUi', 'system');
      await until(async () => {
        const now = await host(page);
        return now.subjectHeight === 36 && now.rowHeight === '40px' && now.surround === 'rgb(255, 0, 0)' && now.sidebarBg === 'rgb(0, 0, 255)' && now.stageBg === 'rgb(0, 255, 255)' && now.numeric === 'normal' && now.font.startsWith('system-ui');
      }, 'the initials bar, the rows, the surround, the stage and the sidebar (palette 900) follow the values');
      assert.equal(await page.evaluate(() => window.__notReloaded), true, 'without a reload');

      // Dark only (docs/adr/0005): a light system setting changes nothing.
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForTimeout(200);
      assert.equal((await host(page)).sidebarBg, 'rgb(0, 0, 255)', 'a light system setting keeps the dark values');

      // The play bar is on another page of the showcase: it takes the kept values too.
      await page.frameLocator('iframe[data-dialstudio-stage]').getByRole('link', { name: 'Play bar: scrub' }).click();
      await until(async () => (await host(page)).playbarHeight === 52, 'the play bar takes its height');
      await until(async () => (await host(page)).sidebarBg === 'rgb(0, 0, 255)', 'and the host keeps the look on that page');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
      await served.close();
    }
  });

  await test('values are kept in showcase/dialstudio/ across a reload and a restart', async () => {
    const copy = copyShowcase();
    copies.push(copy);
    let opened = await open(copy);
    try {
      await choose(opened.page);
      const slider = opened.page.locator('[data-dialstudio-sidebar]').getByRole('slider', { name: '侧栏宽度', exact: true });
      await slider.focus();
      for (let i = 0; i < 4; i++) await opened.page.keyboard.press('ArrowRight');
      await until(async () => (await host(opened.page)).sidebarWidth === 304, 'four steps right');
      const file = path.join(copy.works, 'appearance.json');
      await until(() => JSON.parse(fs.readFileSync(file, 'utf8')).values.sidebarWidth === 304, 'the value is in the Subject file');

      await opened.page.reload();
      await opened.page.locator('[data-dialstudio-sidebar] .dialkit-panel').first().waitFor();
      await until(async () => (await host(opened.page)).sidebarWidth === 304, 'kept across a reload');
    } finally {
      await opened.context.close();
      await opened.served.close();
    }
    opened = await open(copy, { page: '/playbar.html' });
    try {
      await until(async () => (await host(opened.page)).sidebarWidth === 304, 'kept across a restart, on another page too');
    } finally {
      await opened.context.close();
      await opened.served.close();
    }
  });

  await test('nothing in the workbench is rasterized at a position frozen at load time', async () => {
    // A `will-change: transform` layer keeps the raster offset it first got while the page was still settling, so a
    // rounded corner in it came out a shade different from one load to the next and the pictures below differed by
    // a pixel about one run in four (#104).
    const copy = copyShowcase();
    copies.push(copy);
    const { served, context, page, stage } = await open(copy);
    try {
      const willChangeTransform = () => [...document.querySelectorAll('*')]
        .filter((el) => getComputedStyle(el).willChange.includes('transform'))
        .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`);
      assert.deepEqual(await page.evaluate(willChangeTransform), [], 'the host page');
      assert.deepEqual(await stage().evaluate(willChangeTransform), [], 'the stage');
    } finally {
      await context.close();
      await served.close();
    }
  });

  await test('at its defaults the Subject changes nothing', async () => {
    for (const scheme of ['dark']) {
      const copy = copyShowcase();
      copies.push(copy);
      const { served, context, page, stage } = await open(copy, { scheme });
      try {
        await page.locator('[data-subject="appearance"]').waitFor();
        await stage().evaluate(() => document.getElementById('dialstudio-showcase-appearance') !== null);
        assert.ok(await page.evaluate(() => document.getElementById('dialstudio-showcase-appearance') !== null), 'the Subject lays its stylesheet over the host page');
        const shot = await still(page, stage());
        const plain = await withoutOverrides(page, stage(), () => still(page, stage()));
        assert.equal(await differentPixels(shot, plain), 0, `${scheme}: the same picture with and without the Subject's stylesheet`);
      } finally {
        await context.close();
        await served.close();
      }
    }
  });

  await test('appearance:save puts the values in theme.css, which then gives the same look on its own', async () => {
    const copy = copyShowcase();
    copies.push(copy);
    dialstudio(copy, 'set', 'appearance.sidebarWidth', '340', 'appearance.radius', '4', 'appearance.slate800', '#102030', 'appearance.fontSizeLabel', '14', 'appearance.fontWeightTitle', '700', 'appearance.darkSurround', '#203040', 'appearance.darkQuietFill', '12', 'appearance.darkShadow', '0 2px 8px rgba(0, 0, 0, 0.6)');
    let opened = await open(copy);
    let tuned;
    try {
      tuned = await still(opened.page, opened.stage());
      assert.equal((await host(opened.page)).sidebarWidth, 340);
    } finally {
      await opened.context.close();
      await opened.served.close();
    }
    const styles = path.join(copy.dist, 'styles.css');
    const result = spawnSync(process.execPath, [tsx, path.join(root, 'showcase/save-appearance.ts'), '--values', path.join(copy.works, 'appearance.json'), '--theme', styles], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(fs.readFileSync(styles, 'utf8'), /--dialstudio-sidebar-width: 340px;/);
    opened = await open(copy);
    try {
      const plain = await withoutOverrides(opened.page, opened.stage(), () => still(opened.page, opened.stage()));
      assert.equal(await differentPixels(plain, tuned), 0, 'theme.css alone gives the tuned look');
    } finally {
      await opened.context.close();
      await opened.served.close();
    }
  });
} finally {
  await browser.close();
  for (const copy of copies) fs.rmSync(copy.scratch, { recursive: true, force: true });
}

console.log(`\n${passed} passed`);
