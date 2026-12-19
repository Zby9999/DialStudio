// Run after npm run build. Label limits, the second layer (Ticket #11): a label over its limit that got past the
// command line (written by hand into a Subject file, or a Subject label or option label in the code) is reported in
// development, on the page and in the console, naming the Subject and the control; so is a Subject label in the code
// that is not English (Ticket #64), React and vanilla; in production nothing is checked. The sidebar never cuts a label off with an ellipsis. The page measures with the real font, the command
// line estimates; both agree on mixed, full-width and English labels. A Vite dev server with mallestudio/vite serves
// scripts/fixtures/label-limits, driven headlessly.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));
const { estimateLabelWidth, LABEL_LIMITS, LABEL_FONTS } = await import(path.join(root, 'dist/store/index.js'));

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'label-limits-'));
fs.cpSync(path.join(root, 'scripts/fixtures/label-limits'), project, { recursive: true });
const works = path.join(project, 'dialstudio/works/default');
function editFile(subject, change) {
  const target = path.join(works, `${subject}.json`);
  const file = JSON.parse(fs.readFileSync(target, 'utf8'));
  change(file);
  fs.writeFileSync(`${target}.tmp`, JSON.stringify(file, null, 2) + '\n');
  fs.renameSync(`${target}.tmp`, target);
}

const dist = (entry) => path.join(root, 'dist', entry);
const serve = (mode) => createServer({
  root: project,
  mode,
  configFile: false,
  logLevel: 'warn',
  clearScreen: false,
  server: { host: '127.0.0.1', port: 0, strictPort: false },
  plugins: [dialkit()],
  resolve: {
    alias: [
      { find: /^mallestudio\/styles\.css$/, replacement: dist('styles.css') },
      { find: /^mallestudio\/vanilla\/styles\.css$/, replacement: dist('vanilla/styles.css') },
      { find: /^mallestudio\/vanilla$/, replacement: dist('vanilla/index.js') },
      { find: /^mallestudio\/store$/, replacement: dist('store/index.js') },
      { find: /^mallestudio$/, replacement: dist('index.js') },
    ],
  },
});
const server = await serve('development');
await server.listen();
const base = server.resolvedUrls.local[0];
let production;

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
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const RULE = '(a CJK character counts 1);';
const hint = (where, label) => ` shorten it and put the explanation in the hint: mallestudio hint ${where} "${label}"`;
const ERRORS = {
  angle: `hero.angle: the label "静止时的上下角度（度，正数从上往下看）" is 19 wide, over the 7 a control label may be ${RULE}${hint('hero.angle', '静止时的上下角度（度，正数从上往下看）')}`,
  section: `hero section "标题文字在窄屏和宽屏两种情况下各自的排版和间距设置": the label "标题文字在窄屏和宽屏两种情况下各自的排版和间距设置" is 25 wide, over the 22 a Section label may be ${RULE} shorten it`,
  shuffle: `hero.shuffle: the label "重新打乱所有方块的颜色并且按照新的顺序重新排列" is 23 wide, over the 20 a button label may be ${RULE}${hint('hero.shuffle', '重新打乱所有方块的颜色并且按照新的顺序重新排列')}`,
  option: `hero.shape option "b": the label "带圆角的长方形卡片默认样式" is 13 wide, over the 12 an option label may be ${RULE} shorten it`,
  // English letters are measured in the page's font, so the width is not a whole number known in advance.
  poster: /Subject "poster": the label "Homepage poster headline for the spring launch" is \d+(\.\d)? wide, over the 18 a Subject label may be \(a CJK character counts 1\); shorten it/,
  banner: `Subject "banner": the label "横幅" is not English, and a Subject label is English only (letters, digits, spaces and ASCII punctuation); write it in English, for example "Banner"`,
  backdrop: `Subject "backdrop": the label "背景" is not English, and a Subject label is English only (letters, digits, spaces and ASCII punctuation); write it in English, for example "Backdrop"`,
  card: `card.radius: the label "卡片四个角的圆角半径" is 10 wide, over the 7 a control label may be ${RULE}${hint('card.radius', '卡片四个角的圆角半径')}`,
};
/** The label errors a document shows, one per line, in order. */
const shownErrors = (frame) => frame.evaluate(() => [...document.querySelectorAll('[data-dialstudio-label-errors] li')].map((item) => item.textContent));
/** Whether `text` is the error `expected` (a string, or a pattern for a width measured in the page). */
const isError = (text, expected) => (expected instanceof RegExp ? expected.test(text) : text === expected);
/** For until: true when a document shows exactly `expected`, else what it shows. */
const showsErrors = async (frame, expected) => {
  const shown = await shownErrors(frame);
  return (shown.length === expected.length && shown.every((text, i) => isError(text, expected[i]))) || shown;
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  // ---------- the workbench, React ----------
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const consoleErrors = [];
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.goto(new URL('__dialstudio', base).href);
  await page.locator('[data-dialstudio-sidebar] [data-dial-panel="hero"]').first().waitFor();

  await until(() => showsErrors(page, [ERRORS.shuffle, ERRORS.section, ERRORS.angle, ERRORS.option]),
    'the sidebar shows, in hero, each of its labels over the limit in the order it draws them: which control, the width and the limit');
  for (const error of [ERRORS.angle, ERRORS.section, ERRORS.shuffle, ERRORS.option, ERRORS.poster, ERRORS.banner]) {
    const found = (text) => (error instanceof RegExp ? error.test(text) : text.includes(error));
    assert.ok(consoleErrors.some(found), `the console has it too: ${error} (console: ${JSON.stringify(consoleErrors)})`);
  }
  // poster's own label, from the code, is shown with poster.
  await page.locator('[data-dialstudio-subjects] [data-subject="poster"]').click();
  await until(() => showsErrors(page, [ERRORS.poster]), 'poster shows its Subject label over the limit');
  // banner's label, from the code, is not English: one error saying so, with an English example, and no width.
  await page.locator('[data-dialstudio-subjects] [data-subject="banner"]').click();
  await until(() => showsErrors(page, [ERRORS.banner]), 'banner shows its Subject label is not English');
  await page.locator('[data-dialstudio-subjects] [data-subject="hero"]').click();
  await page.locator('[data-dialstudio-sidebar] [data-dial-panel="hero"]').first().waitFor();

  // No label in the sidebar is cut off with an ellipsis: only values (a colour, a file name, a text, a preset's
  // name; a select shows its option's label, which is not cut off either) and the toolbar's own words (Save changes) may be.
  const cut = await page.evaluate(() => {
    const values = ['dialkit-color-value', 'dialkit-image-value', 'dialkit-text-input', 'dialkit-preset-label', 'dialkit-preset-name', 'dialkit-action-label'];
    return [...document.querySelectorAll('[data-dialstudio-sidebar] *')]
      .filter((node) => getComputedStyle(node).textOverflow === 'ellipsis' && !values.some((name) => node.classList.contains(name)))
      .map((node) => node.className);
  });
  assert.deepEqual(cut, [], 'no label is drawn with an ellipsis');
  const angle = await page.evaluate(() => {
    const row = document.querySelector('[data-dialstudio-sidebar] [data-dial-path="angle"]');
    const text = [...row.querySelectorAll('*')].find((node) => node.childElementCount === 0 && node.textContent.startsWith('静止时'));
    const style = getComputedStyle(text);
    return { text: text.textContent, clipped: style.overflowX !== 'visible' && text.scrollWidth > text.clientWidth };
  });
  assert.deepEqual(angle, { text: '静止时的上下角度（度，正数从上往下看）', clipped: false }, 'the long label is drawn whole, not hidden');

  // Fixing a label in the file takes its error away at once; breaking one brings it.
  editFile('hero', (file) => { file.structure.controls.angle.label = '角度'; });
  await until(() => showsErrors(page, [ERRORS.shuffle, ERRORS.section, ERRORS.option]), 'a fixed label is no longer reported');
  editFile('hero', (file) => { file.structure.controls.visible.label = 'Show the hero title and its subtitle'; });
  await until(async () => (await shownErrors(page)).some((text) => text.startsWith('hero.visible: the label "Show the hero title and its subtitle" is ')), 'a label made too long by hand is reported');
  editFile('hero', (file) => {
    Object.assign(file.structure.controls, { visible: { label: '显示' }, shuffle: { label: '打乱' } });
    file.structure.sections[0].label = '位置';
  });
  await until(() => showsErrors(page, [ERRORS.option]), 'only the option in the code is left');

  // ---------- the estimate (command line) against the measurement (page) ----------
  const samples = [
    ['control', '静止时的上下角度（度，正数从上往下看）'], ['control', 'Hero 标题大小'], ['control', 'Hero 标题'],
    ['control', 'Background blur'], ['control', 'Blur radius'], ['control', 'Opacity'], ['control', 'Line height'],
    ['control', '字号（px）'], ['control', '角度（度）'], ['control', '角度（度），正'], ['control', '角度（度），正数'], ['control', '尺寸：“大”'], ['control', '旋转 360°'],
    ['control', 'Size (px)'], ['control', 'iiiiiiiiiiii'], ['control', 'WWWWWWW'], ['control', '六个汉字宽度'],
    ['control', 'Hero 标题的字体大小'], ['control', 'Background blur radius'], ['control', '旋转角度（度），正数'], ['control', '九个汉字宽度的标签'], ['control', '七个汉字的宽度'],
    ['button', '重播'], ['button', 'Replay'], ['button', 'Play all'], ['button', 'Shuffle every tile and play the intro again'],
    ['subject', '主视觉'], ['subject', 'Hero title'], ['subject', 'Footer with copyright notice and the links'],
    ['section', '位置与大小'], ['section', 'Layout & size'], ['option', '圆形'], ['option', 'Rounded card'], ['option', 'Rounded card corners'],
  ];
  const measured = await page.evaluate(({ samples, fonts }) => {
    const context = document.createElement('canvas').getContext('2d');
    return samples.map(([kind, label]) => {
      context.font = fonts[kind].font;
      return context.measureText(label).width / fonts[kind].size;
    });
  }, { samples, fonts: LABEL_FONTS });
  let worst = 0;
  samples.forEach(([kind, label], i) => {
    const estimate = estimateLabelWidth(label);
    const error = estimate - measured[i];
    worst = Math.max(worst, Math.abs(error));
    assert.equal(estimate > LABEL_LIMITS[kind], measured[i] > LABEL_LIMITS[kind], `${kind} "${label}": estimated ${estimate.toFixed(2)}, measured ${measured[i].toFixed(2)}, against ${LABEL_LIMITS[kind]}: the two layers agree`);
    assert.ok(Math.abs(error) <= Math.max(0.25, measured[i] * 0.06), `${kind} "${label}": the estimate ${estimate.toFixed(2)} is near the measured ${measured[i].toFixed(2)}`);
  });
  console.log(`  estimate against measurement: ${samples.length} labels, worst difference ${worst.toFixed(2)} CJK characters`);
  await page.close();

  // ---------- vanilla, the page's own panel ----------
  const vanilla = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await vanilla.goto(new URL('vanilla.html', base).href);
  await until(() => showsErrors(vanilla, [ERRORS.card, ERRORS.backdrop]), 'the vanilla panels show card.radius over its limit and backdrop\'s label not English');
  await vanilla.close();

  // ---------- production: nothing is checked ----------
  production = await serve('production');
  await production.listen();
  const quiet = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const quietErrors = [];
  quiet.on('console', (message) => { if (message.type() === 'error') quietErrors.push(message.text()); });
  await quiet.goto(new URL('vanilla.html', production.resolvedUrls.local[0]).href);
  await quiet.locator('[data-dial-panel="card"]').first().waitFor();
  await quiet.waitForTimeout(300);
  assert.deepEqual(await shownErrors(quiet), [], 'in production the page shows no label errors');
  await quiet.locator('[data-dial-panel="backdrop"]').first().waitFor();
  assert.ok(!quietErrors.some((text) => text.includes('wide, over the') || text.includes('is not English')), `nor writes them to the console (${JSON.stringify(quietErrors)})`);

  console.log('Label limits at run time: labels over the limit and Subject labels not in English reported in development (workbench, React, vanilla), live with the file, none in production; no label cut off; estimate and measurement agree');
} finally {
  await browser.close();
  await server.close();
  await production?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
