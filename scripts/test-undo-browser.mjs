// Run after npm run build. Undo and redo (Ticket #16). A Vite page (scripts/fixtures/undo) in the workbench declares two
// Subjects: hero (two sliders, a text field, a toggle) and box (a locked pair). Driven headlessly with a real pointer and
// real keys. Checks: after a drag, Cmd+Z takes the value back to where it was before the drag in one press, and the
// value is kept in the Subject file; Cmd+Shift+Z brings it back; a value an agent set with `mallestudio set` is undone
// too; a drag on a locked pair, which moves both values, is one step; the reset button and a color token choice are one step each, as is one `mallestudio set` however many Subjects it changes; the keys work with
// focus in the sidebar and in the stage, and a text field keeps its own undo.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { listWorks } from './lib/studio-workbench.mjs';
import { checkSuccessiveSets } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));
const cli = path.join(root, 'dist/writer/cli.js');

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'undo-'));
fs.cpSync(path.join(root, 'scripts/fixtures/undo'), project, { recursive: true });
const fileValues = (key, work = 'default') => JSON.parse(fs.readFileSync(path.join(project, `dialstudio/works/${work}/${key}.json`), 'utf8')).values;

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
      { find: /^mallestudio\/styles\.css$/, replacement: dist('styles.css') },
      { find: /^mallestudio\/store$/, replacement: dist('store/index.js') },
      { find: /^mallestudio$/, replacement: dist('index.js') },
    ],
  },
});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');

function dialstudio(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8' });
  assert.equal(result.status, 0, `mallestudio ${args.join(' ')} succeeds (${result.stderr})`);
  return result.stdout;
}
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

/** Drag a slider's handle from one fraction of its track to another, a pixel at a time. */
async function drag(page, slider, from, to) {
  const box = await slider.boundingBox();
  const y = box.y + box.height / 2;
  const at = (fraction) => Math.round(box.x + fraction * box.width);
  await page.mouse.move(at(from), y);
  await page.mouse.down();
  const step = at(to) > at(from) ? 1 : -1;
  for (let x = at(from) + step; step > 0 ? x <= at(to) : x >= at(to); x += 2 * step) await page.mouse.move(x, y);
  await page.mouse.up();
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto(`${origin}/__dialstudio`);
  const stage = () => page.frameLocator('iframe[data-dialstudio-stage]');
  await stage().locator('#out').waitFor();
  const frame = () => page.frames().find((f) => f !== page.mainFrame());
  const values = (id) => frame().evaluate((id) => globalThis[Symbol.for('dialkit.v2.DialStore')].getValues(id), id);
  const shown = async () => JSON.parse(await stage().locator('#out').textContent());
  const sidebar = page.locator('[data-dialstudio-sidebar]');
  const mod = /Mac/.test(await page.evaluate(() => navigator.platform)) ? 'Meta' : 'Control';
  const undo = () => page.keyboard.press(`${mod}+z`);
  const redo = () => page.keyboard.press(`${mod}+Shift+z`);
  const size = sidebar.getByRole('slider', { name: '大小', exact: true });
  await size.waitFor();

  // A single physical drag can span several writes. The peer should
  // receive each intermediate value but undo the gesture in one step.
  const peer = await page.context().newPage();
  await peer.goto(`${origin}/__dialstudio`);
  const peerOutput = peer.frameLocator('iframe[data-dialstudio-stage]').locator('#out');
  const bothShow = async value => {
    await until(async () => fileValues('hero').size === value && (await shown()).size === value &&
      JSON.parse(await peerOutput.innerText()).size === value, `Both stages and disk should show ${value}, disk has ${fileValues('hero').size}`);
  };
  await bothShow(40);
  const track = await size.boundingBox();
  const move = fraction => page.mouse.move(track.x + track.width * fraction, track.y + track.height / 2, { steps: 5 });
  await move(.4);
  await page.mouse.down();
  let last = 40;
  for (const position of [.6, .75, .9]) {
    await move(position);
    const current = Number(await size.getAttribute('aria-valuenow'));
    assert.ok(current > last);
    await bothShow(current);
    console.log('Held slider on both stages and disk:', current);
    last = current;
  }
  await page.mouse.up();
  await peer.keyboard.press(`${mod}+z`);
  await until(() => fileValues('hero').size !== last, 'Peer undo reached disk');
  await bothShow(40);
  await peer.keyboard.press(`${mod}+Shift+z`);
  await bothShow(last);
  await peer.keyboard.press(`${mod}+z`);
  await bothShow(40);
  // An independent edit landing in the middle of a gesture keeps its
  // own place on top of the peer's stack, just as in the source tab.
  await move(.4);
  await page.mouse.down();
  await move(.6);
  await bothShow(Number(await size.getAttribute('aria-valuenow')));
  dialstudio('set', 'hero.gap', '14');
  await until(async () => JSON.parse(await peerOutput.innerText()).gap === 14 && (await shown()).gap === 14, 'command mid-drag');
  await move(.8);
  const finalSize = Number(await size.getAttribute('aria-valuenow'));
  await bothShow(finalSize);
  await page.mouse.up();
  await peer.keyboard.press(`${mod}+z`);
  await until(() => fileValues('hero').gap === 8, 'peer undoes the command alone');
  await bothShow(finalSize);
  await peer.keyboard.press(`${mod}+z`);
  await bothShow(40);
  await peer.close();

  // 1. A drag, then Cmd+Z: the value goes back to where it was before the drag, in one press, and is kept.
  await drag(page, size, 0.4, 0.8);
  const dragged = (await values('hero')).size;
  assert.ok(dragged > 60, `the drag moved the value (${dragged})`);
  await until(() => fileValues('hero').size === dragged, 'the drag is kept in the file');
  await undo();
  await until(async () => (await values('hero')).size === 40, 'one Cmd+Z takes the whole drag back');
  await until(async () => (await shown()).size === 40, 'the page sees the value from before the drag');
  await until(() => fileValues('hero').size === 40, 'the undone value is kept in the file');

  // 2. Cmd+Shift+Z redoes it.
  await redo();
  await until(async () => (await values('hero')).size === dragged, 'Cmd+Shift+Z brings the drag back');
  await until(() => fileValues('hero').size === dragged, 'the redone value is kept in the file');

  // 3. A value an agent set from the command line is undone too, here with focus in the stage.
  await page.waitForTimeout(300);
  dialstudio('set', 'hero.gap', '20');
  await until(async () => (await values('hero')).gap === 20, "the agent's value reaches the page");
  await stage().locator('#out').click();
  await undo();
  await until(async () => (await values('hero')).gap === 8, "Cmd+Z in the stage undoes the agent's change");
  await until(() => fileValues('hero').gap === 8, 'and the undone value is kept in the file');
  assert.equal((await values('hero')).size, dragged, 'one step: the drag before it stays');
  await redo();
  await until(async () => (await values('hero')).gap === 20, "Cmd+Shift+Z redoes the agent's change");

  // 4. A drag on a locked pair moves both values, and is one step.
  const subject = (key) => sidebar.locator(`[data-dialstudio-subjects] [data-subject="${key}"]`).click();
  await subject('box');
  const left = sidebar.getByRole('slider', { name: '内边距 左', exact: true });
  await drag(page, left, 0.25, 0.75);
  const moved = await values('box');
  assert.ok(moved.padLeft > 30 && moved.padRight === moved.padLeft, `the locked drag moved both (${moved.padLeft}, ${moved.padRight})`);
  await undo();
  await until(async () => { const v = await values('box'); return v.padLeft === 16 && v.padRight === 16; }, 'one Cmd+Z takes both values of the locked pair back');
  await until(() => { const v = fileValues('box'); return v.padLeft === 16 && v.padRight === 16; }, 'both kept in the file');
  assert.equal((await values('hero')).gap, 20, 'the one stack spans Subjects: only the pair drag was undone');

  // 5. The reset button is one step.
  await subject('hero');
  await page.waitForTimeout(300);
  dialstudio('set', 'hero.visible', 'false');
  await until(async () => (await values('hero')).visible === false, "the agent's toggle reaches the page");
  await sidebar.getByRole('button', { name: 'Reset 显示 to default', exact: true }).click();
  await until(async () => (await values('hero')).visible === true, 'the reset button puts the default back');
  await undo();
  await until(async () => (await values('hero')).visible === false, 'Cmd+Z undoes the reset');
  await undo();
  await until(async () => (await values('hero')).visible === true, "a second Cmd+Z undoes the agent's change before it");

  // 6. A new change after an undo drops what could be redone.
  await drag(page, size, 0.8, 0.2);
  const fresh = (await values('hero')).size;
  await redo();
  await page.waitForTimeout(200);
  assert.equal((await values('hero')).visible, true, 'nothing to redo after a new change');
  assert.equal((await values('hero')).size, fresh, 'the new change stands');

  // 7. In a text field, Cmd+Z is the field's own: the workbench's stack is left alone.
  const text = sidebar.getByRole('textbox', { name: '文字', exact: true });
  await text.click();
  await text.press(`${mod}+a`);
  await text.press('ArrowRight');
  await page.keyboard.type('!');
  await until(async () => (await values('hero')).title === 'Hello!', `typing reaches the store (${JSON.stringify(await values('hero'))}, ${await text.inputValue()})`);
  await undo();
  await until(async () => (await text.inputValue()) === 'Hello', "the field's own undo takes the typing back");
  assert.equal((await values('hero')).size, fresh, 'Cmd+Z in a text field does not undo the last drag');
  // Typing in one field is one step; typing taken back in the field leaves no step behind.
  await page.keyboard.type('ab');
  await until(async () => (await values('hero')).title === 'Helloab', 'more typing reaches the store');
  await stage().locator('#out').click();
  await undo();
  await until(async () => (await values('hero')).title === 'Hello', 'one Cmd+Z outside the field takes back all the typing');
  await undo();
  await until(async () => (await values('hero')).size === dragged, 'the next Cmd+Z reaches the drag before the typing');

  // 8. Choosing a color token is one step each.
  const swatch = sidebar.locator('.dialkit-control[data-dial-path="tint"] .dialkit-color-swatch');
  const picker = page.getByRole('dialog', { name: '颜色 color picker' });
  const token = (name) => picker.getByRole('group', { name: '颜色 color tokens' }).getByRole('button', { name, exact: true });
  await swatch.click();
  await picker.waitFor();
  await token('--brand').click();
  await token('--ink').click();
  await until(async () => (await values('hero')).tint === 'var(--ink)', 'two tokens chosen in turn');
  await page.keyboard.press('Escape');
  await picker.waitFor({ state: 'detached' });
  await undo();
  await until(async () => (await values('hero')).tint === 'var(--brand)', 'Cmd+Z takes back the second token only');
  await undo();
  await until(async () => (await values('hero')).tint === '#ff0000', 'a second Cmd+Z takes back the first');
  await until(() => fileValues('hero').tint === '#ff0000', 'kept in the file');

  // 9. An agent's change landing mid-drag is its own step and leaves the drag one step; Cmd+Z mid-drag waits.
  const startSize = (await values('hero')).size;
  const box = await size.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.3, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.01), y);
  dialstudio('set', 'hero.gap', '5');
  await until(async () => (await values('hero')).gap === 5, "the agent's value lands mid-drag");
  await undo();
  for (let i = 11; i <= 30; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.01), y);
  await page.mouse.up();
  const midDrag = await values('hero');
  assert.equal(midDrag.gap, 5, 'Cmd+Z mid-drag undid nothing');
  assert.notEqual(midDrag.size, startSize, 'the drag went on');
  await undo();
  await undo();
  await until(async () => { const v = await values('hero'); return v.size === startSize && v.gap === 20; }, 'two Cmd+Z take back the drag and the agent\'s change, one step each');
  await undo();
  await until(async () => (await values('hero')).tint === '#ff0000' && (await values('hero')).size === startSize, 'a third reaches the step before them');

  // 10. One `mallestudio set` that changes two Subjects is one step: one Cmd+Z takes both back, one Cmd+Shift+Z redoes both.
  // Two commands run straight after each other (as with `&&`) are two steps.
  await page.waitForTimeout(300);
  const heroBefore = (await values('hero')).gap;
  dialstudio('set', 'hero.gap', '12', 'box.padLeft', '30');
  await until(async () => (await values('hero')).gap === 12 && (await values('box')).padLeft === 30, 'one command changes both Subjects');
  await undo();
  await until(async () => (await values('hero')).gap === heroBefore && (await values('box')).padLeft === 16, 'one Cmd+Z takes both Subjects back');
  await until(() => fileValues('hero').gap === heroBefore && fileValues('box').padLeft === 16, 'both kept in their files');
  await redo();
  await until(async () => (await values('hero')).gap === 12 && (await values('box')).padLeft === 30, 'one Cmd+Shift+Z redoes both');
  await until(() => fileValues('hero').gap === 12 && fileValues('box').padLeft === 30, 'the redo kept in both files');
  await page.waitForTimeout(300);
  dialstudio('set', 'hero.gap', '3');
  dialstudio('set', 'box.padLeft', '40');
  await until(async () => (await values('hero')).gap === 3 && (await values('box')).padLeft === 40, 'two commands in a row land');
  await undo();
  await until(async () => (await values('box')).padLeft === 30, 'Cmd+Z takes back the later command');
  assert.equal((await values('hero')).gap, 3, 'and only the later one: the earlier command is a step of its own');
  await undo();
  await until(async () => (await values('hero')).gap === 12, 'the next Cmd+Z takes back the earlier command');

  // 11. One batch publishes the final values together. Its control labels stay outside value history.
  await until(() => fileValues('hero').gap === 12 && fileValues('box').padLeft === 30, 'both undos persisted');
  dialstudio('batch', JSON.stringify([
    ['set', 'hero.gap', '4'],
    ['label', 'hero.gap', '新间距'],
    ['set', 'box.padRight', '18'],
    ['set', 'hero:新间距', '10'],
  ]));
  const updated = sidebar.getByRole('slider', { name: '新间距', exact: true });
  const matches = async (gap, pad) => {
    const box = await values('box');
    return (await values('hero')).gap === gap && box.padLeft === pad && box.padRight === pad;
  };
  await until(() => matches(10, 18), 'batch applies the last value and both sides of the locked pair');
  await updated.waitFor();
  await undo();
  await until(() => matches(12, 30), 'one undo takes the whole batch back without visiting intermediate values');
  assert.ok(await updated.isVisible(), 'undo keeps the new label');
  await until(() => fileValues('hero').gap === 12 && fileValues('box').padLeft === 30, 'undo kept on disk');
  await redo();
  await until(() => matches(10, 18), 'one redo reapplies the batch');
  await until(() => fileValues('hero').gap === 10 && fileValues('box').padLeft === 18, 'redo kept on disk');
  console.log('A mixed batch has one value history step across Subjects. The new label stays in place.');
  await checkSuccessiveSets({ bench: page, project, cli, gap: async () => (await values('hero')).gap, original: 10 });

  // Keep the server busy until these separate commands have finished. The
  // watcher can now read only the last file, but every command is undoable.
  for (const gap of [4, 15, 21, 9, 17]) dialstudio('set', 'hero.gap', String(gap));
  await until(() => matches(17, 18), 'the last value reaches the page after the server catches up');
  for (const gap of [9, 21, 15, 4, 10]) {
    await undo();
    await until(async () => (await matches(gap, 18)) && fileValues('hero').gap === gap,
      `undo reaches gap ${gap} even when the watcher sees only the final file`);
  }
  console.log('A busy server preserves every command in order, even on the same Subject.');

  // Simulate a clock with coarser precision than two successful writes.
  const clock = path.join(project, 'clock.cjs');
  fs.writeFileSync(clock, 'global.Date = class extends Date { constructor(...args) { super(...(args.length ? args : [1700000000000])); } };');
  for (const gap of [11, 13]) {
    const result = spawnSync(process.execPath, ['--require', clock, cli, 'set', 'hero.gap', String(gap)],
      { cwd: project, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
  await until(() => matches(13, 18), 'two commands have reached the page');
  for (const gap of [11, 10]) {
    await undo();
    await until(async () => (await matches(gap, 18)) && fileValues('hero').gap === gap,
      `separate commands with one timestamp still undo separately to ${gap}`);
  }

  // The same stage in a named Work has its own history and file notifications.
  listWorks(project, 'default', 'night');
  const night = await browser.newPage();
  night.on('pageerror', error => errors.push(error.message));
  await night.goto(`${origin}/__dialstudio?work=night`);
  const output = night.frameLocator('iframe[data-dialstudio-stage]').locator('#out');
  async function checkBatch(gap, pad) {
    await until(async () => {
      const visible = JSON.parse(await output.innerText());
      const box = fileValues('box', 'night');
      return visible.gap === gap && visible.padLeft === pad && visible.padRight === pad &&
        fileValues('hero', 'night').gap === gap && box.padLeft === pad && box.padRight === pad;
    }, `night shows gap ${gap} and padding ${pad} on stage and disk`);
    assert.equal((await shown()).gap, 10);
    assert.equal((await shown()).padLeft, 18);
    assert.equal(fileValues('hero').gap, 10);
    assert.equal(fileValues('box').padLeft, 18);
  }
  await checkBatch(8, 16);
  dialstudio('batch', '--work=night', JSON.stringify([
    ['label', 'hero.gap', '夜间距'], ['set', 'hero:夜间距', '14'], ['set', 'box.padLeft', '25'],
  ]));
  const namedGap = night.getByRole('slider', { name: '夜间距', exact: true });
  await namedGap.waitFor();
  await checkBatch(14, 25);
  await output.click();
  await night.keyboard.press(`${mod}+z`);
  await checkBatch(8, 16);
  assert.equal(await namedGap.getAttribute('aria-valuenow'), '8');
  await night.keyboard.press(`${mod}+Shift+z`);
  await checkBatch(14, 25);
  assert.equal(await namedGap.getAttribute('aria-valuenow'), '14');
  assert.ok(await updated.isVisible());
  console.log('A named batch undoes and redoes across two Subjects on stage and disk, leaving both Works’ labels intact.');

  // A literal title must leave the trailing Work selector intact.
  const nightTitle = night.locator('[data-dialstudio-sidebar]').getByRole('textbox', { name: 'Title', exact: true });
  async function checkTitle(title) {
    await until(async () => JSON.parse(await output.innerText()).title === title &&
      await nightTitle.inputValue() === title && fileValues('hero', 'night').title === title,
      `night shows ${title} in the sidebar, on stage and on disk`);
    assert.equal((await shown()).title, 'Hello');
    assert.equal(fileValues('hero').title, 'Hello');
  }
  await checkTitle('Hello');
  dialstudio('set', 'hero.title', '--', '--work=night');
  assert.equal(fileValues('hero').title, 'Hello');
  await checkTitle('--');
  await night.keyboard.press(`${mod}+z`);
  await checkTitle('Hello');
  await night.keyboard.press(`${mod}+Shift+z`);
  await checkTitle('--');
  console.log('A literal -- title and its keyboard undo and redo stay in the selected Work.');

  // The page declares a CSS variable with the same name as the selector.
  const swatchRow = night.locator('.dialkit-control[data-dial-path="tint"]');
  const workToken = night.getByRole('dialog').getByRole('button', { name: '--work', exact: true });
  async function checkTint(tint) {
    await until(async () => JSON.parse(await output.innerText()).tint === tint &&
      fileValues('hero', 'night').tint === tint, `night shows ${tint} on stage and disk`);
    await swatchRow.locator('.dialkit-color-swatch').click();
    await workToken.waitFor();
    assert.equal(await workToken.getAttribute('aria-pressed'), String(tint === 'var(--work)'));
    await night.keyboard.press('Escape');
    await workToken.waitFor({ state: 'detached' });
    assert.equal((await shown()).tint, '#ff0000');
    assert.equal(fileValues('hero').tint, '#ff0000');
  }
  await checkTint('#ff0000');
  const reply = dialstudio('set', 'hero.tint', '--work', '--work', 'night', '--json');
  assert.deepEqual(JSON.parse(reply), [{ path: 'hero.tint', from: '#ff0000', to: 'var(--work)' }]);
  await checkTint('var(--work)');
  await output.click();
  await night.keyboard.press(`${mod}+z`);
  await checkTint('#ff0000');
  await output.click();
  await night.keyboard.press(`${mod}+Shift+z`);
  await checkTint('var(--work)');
  console.log('The --work color token follows CLI set, undo and redo in the named Work only.');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Undo: a drag undone in one press and kept, redo, an agent\'s set undone with focus in the stage, a locked pair drag as one step, the reset button as one step, one stack across Subjects, redo dropped after a new change, text fields keep their own undo, a color token choice as one step, an agent\'s change mid-drag as its own step, Cmd+Z mid-drag ignored, one command over two Subjects as one step — passed');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
