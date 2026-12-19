// Run after npm run build. The play bar (Ticket #24): a page gives a duration (and a replay callback) and gets a
// play bar at the bottom of the workbench's stage. A Vite page (scripts/fixtures/playbar) in React and in plain
// JavaScript, opened at /__dialstudio and driven headlessly. Checks where the bar sits (below the stage, beside
// the sidebar, the page's viewport shrunk to match), play, pause and replay, scrubbing that the page follows in
// every frame with no lag, clicking to jump, Space and the arrow keys from the stage and from the sidebar, the
// time shown while dragging, a hit area of at least 24px, the bar on a page opened directly, and playback buttons
// refused in development. A page that can't render by time (replay only, #58) gets no bar: a replay button in the
// sidebar's (or the floating panel's) title bar, and one replay by itself after each change in a Transition control.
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
const project = fs.mkdtempSync(path.join(scratch, 'playbar-'));
fs.cpSync(path.join(root, 'scripts/fixtures/playbar'), project, { recursive: true });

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
      { find: /^mallestudio\/vanilla$/, replacement: dist('vanilla/index.js') },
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
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a} is not ${b} (±${tolerance})`);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
const open = async (url) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(url);
  return page;
};

/** The workbench with `page` in its stage, once the page has drawn. */
async function workbench(pagePath) {
  const page = await open(`${origin}/__dialstudio${pagePath ? `?page=${encodeURIComponent(pagePath)}` : ''}`);
  const frame = () => page.frames().find((f) => f !== page.mainFrame());
  await until(async () => !!(await frame()?.evaluate(() => document.querySelector('#time, #runs') !== null)), 'the page is in the stage');
  return { page, frame };
}

try {
  // ---- A page that renders by the play bar's time (React) ----
  {
    const { page, frame } = await workbench('');
    const bar = page.locator('[data-dialstudio-playbar]');
    await bar.waitFor();

    // 1. The bar is at the bottom of the stage area, beside the sidebar; the stage (the page's viewport) ends where it begins.
    const stageArea = await page.locator('.dialstudio-stage-area').boundingBox();
    const stage = await page.locator('iframe[data-dialstudio-stage]').boundingBox();
    const sidebar = await page.locator('[data-dialstudio-sidebar]').boundingBox();
    const barBox = await bar.boundingBox();
    near(barBox.y + barBox.height, stageArea.y + stageArea.height, 0.5, 'the bar sits at the bottom of the stage area');
    near(barBox.x, stageArea.x, 0.5, 'the bar starts at the stage\'s left edge');
    assert.ok(barBox.x + barBox.width <= sidebar.x + 0.5, 'the bar does not reach under the sidebar');
    near(stage.y + stage.height, barBox.y, 0.5, 'the stage ends where the bar begins: the bar covers none of the page');
    const viewport = await frame().evaluate(() => ({ width: innerWidth, height: innerHeight }));
    near(viewport.height, stage.height, 0.5, 'the page\'s viewport is the stage, shortened by the bar');
    assert.equal(await frame().locator('[data-dialstudio-playbar]').count(), 0, 'the page draws no bar of its own in the stage');
    console.log('  ✓ the bar sits below the stage, beside the sidebar');

    // 2. A clock starts playing from 0; pause stops the time the page draws; play goes on from there; replay
    // goes back to 0, plays, and calls the page's callback.
    const pageTime = () => frame().evaluate(() => Number(document.getElementById('time').textContent));
    const toggle = bar.locator('[data-playbar="toggle"]');
    const replay = bar.locator('[data-playbar="replay"]');
    await until(async () => (await pageTime()) > 0.2, 'the clock plays on its own once declared');
    assert.equal(await toggle.getAttribute('aria-label'), 'Pause', 'while playing the button pauses');
    // The pointer may rest on the button: Dialkit's tooltip then holds the title in data-dial-title (src/tooltip.ts).
    const title = async () => (await toggle.getAttribute('title')) ?? (await toggle.getAttribute('data-dial-title'));
    assert.equal(await title(), 'Pause (Space)');
    assert.equal(await bar.getAttribute('aria-label'), 'Play bar');
    assert.equal(await replay.getAttribute('aria-label'), 'Replay');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-label'), 'Play');
    assert.equal(await title(), 'Play (Space)');
    const paused = await pageTime();
    await page.waitForTimeout(150);
    assert.equal(await pageTime(), paused, 'paused: the time stands still');
    assert.ok(paused > 0 && paused < 2, `paused midway (${paused})`);
    await toggle.click();
    await until(async () => (await pageTime()) > paused + 0.05, 'play goes on from where it paused');
    await until(async () => (await pageTime()) === 2, 'the clock plays to the end', 4000);
    assert.equal(await toggle.getAttribute('aria-label'), 'Play', 'at the end it stops');
    assert.match(await bar.locator('[data-playbar="time"]').innerText(), /2\.00s \/ 2\.00s/);
    await replay.click();
    assert.equal(await frame().evaluate(() => window.__replays), 1, 'replay calls the page\'s callback');
    const afterReplay = await pageTime();
    assert.ok(afterReplay < 0.2, `replay starts over (${afterReplay})`);
    await until(async () => (await pageTime()) > afterReplay, 'and plays');
    await toggle.click();
    console.log('  ✓ play, pause and replay');

    // 3. Scrubbing. The track's hit area is at least 24px tall. Pressing anywhere on it jumps there at once; while
    // dragging, the time is shown by the pointer, and in every frame the page draws exactly the pointer's time:
    // nothing eases toward it, nothing is a frame behind.
    const track = bar.locator('[data-playbar="track"]');
    const box = await track.boundingBox();
    assert.ok(box.height >= 24, `the track's hit area is ${box.height}px tall, at least 24px`);
    const y = box.y + box.height / 2;
    const timeAt = (x) => Math.min(2, Math.max(0, (x - box.x) / box.width * 2));
    /** What the page has drawn by its next frame: the time it rendered and the ball's position. */
    const drawnNextFrame = () => frame().evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve({
      time: Number(document.getElementById('time').textContent),
      ball: new DOMMatrix(getComputedStyle(document.getElementById('ball')).transform).m41,
      renders: window.__drawn.length,
    }))));
    const scrub = bar.locator('.dialstudio-playbar-scrub');

    // A click at a quarter, then at 90%: each is where the page is in the next frame.
    for (const at of [0.25, 0.9, 0.5]) {
      const x = box.x + box.width * at;
      await page.mouse.click(x, y);
      const drawn = await drawnNextFrame();
      near(drawn.time, timeAt(x), 1e-3, `a click at ${at * 100}% jumps there`);
      near(drawn.ball, timeAt(x) * 100, 0.1, 'and the page draws it');
    }
    assert.equal(await toggle.getAttribute('aria-label'), 'Play', 'a jump leaves the clock paused');

    // A drag across the track, 30 moves: after each, the page's next frame shows the pointer's time.
    let x = box.x + box.width * 0.1;
    await page.mouse.move(x, y);
    await page.mouse.down();
    let first = await drawnNextFrame();
    near(first.time, timeAt(x), 1e-3, 'pressing jumps to the pointer');
    assert.equal(await scrub.isVisible(), true, 'while dragging the time is shown');
    for (let i = 1; i <= 30; i++) {
      x = box.x + box.width * (0.1 + 0.8 * i / 30) + (i % 2 ? 3.5 : 0);
      await page.mouse.move(x, y);
      const drawn = await drawnNextFrame();
      near(drawn.time, timeAt(x), 1e-3, `move ${i}: the page draws the pointer's time in the next frame`);
      near(drawn.ball, timeAt(x) * 100, 0.1, `move ${i}: and its ball is there`);
      assert.equal(await scrub.innerText(), `${timeAt(x).toFixed(2)}s`, `move ${i}: the shown time is the pointer's`);
      const scrubBox = await scrub.boundingBox();
      near(scrubBox.x + scrubBox.width / 2, x, 1.5, `move ${i}: the shown time is by the pointer`);
    }
    // Off the end of the track: held at the end.
    await page.mouse.move(box.x + box.width + 40, y);
    near((await drawnNextFrame()).time, 2, 1e-9, 'dragging past the end holds at the end');
    await page.mouse.move(x, y);
    await page.mouse.up();
    const settled = await drawnNextFrame();
    near(settled.time, timeAt(x), 1e-3, 'letting go leaves the time where the pointer was');
    assert.equal(await scrub.isVisible(), false, 'the shown time goes away after the drag');
    await page.waitForTimeout(100);
    assert.equal((await drawnNextFrame()).time, settled.time, 'nothing moves after letting go');
    console.log('  ✓ scrubbing: click jumps, drag followed in every frame, time shown, hit area ≥ 24px');

    // 4. Keys, with focus in the stage and with focus in the sidebar: Space plays and pauses, ← and → step one frame
    // (1/60 s) and pause. The play bar takes these keys from the page; a key pressed on a control (the page's own
    // button, a slider in the sidebar) stays that control's.
    const FRAME = 1 / 60;
    const keysCheck = async (where) => {
      const start = (await drawnNextFrame()).time;
      const onFrame = Math.round(start / FRAME);
      await page.keyboard.press('ArrowRight');
      near((await drawnNextFrame()).time, (onFrame + 1) * FRAME, 1e-9, `${where}: → steps one frame`);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      near((await drawnNextFrame()).time, (onFrame - 1) * FRAME, 1e-9, `${where}: ← steps back one frame`);
      await page.keyboard.press('Space');
      assert.equal(await toggle.getAttribute('aria-label'), 'Pause', `${where}: Space plays`);
      const from = (await drawnNextFrame()).time;
      await until(async () => (await drawnNextFrame()).time > from + 0.05, `${where}: and the time runs`);
      await page.keyboard.press('Space');
      assert.equal(await toggle.getAttribute('aria-label'), 'Play', `${where}: Space again pauses`);
      await page.keyboard.press('ArrowRight');
      assert.equal(await toggle.getAttribute('aria-label'), 'Play', `${where}: stepping leaves it paused`);
      // Back to the middle, so the next round has room both ways.
      await page.mouse.click(box.x + box.width / 2, y);
    };
    const pageKeys = () => frame().evaluate(() => window.__keys.splice(0));

    // Focus in the stage: on the page itself.
    await page.locator('iframe[data-dialstudio-stage]').click({ position: { x: 300, y: 300 } });
    await pageKeys();
    await keysCheck('focus in the stage');
    assert.deepEqual((await pageKeys()).filter((code) => /Space|Arrow/.test(code)), [], 'the page does not also get the play bar\'s keys');

    // Focus in the sidebar, on no control.
    await page.locator('[data-dialstudio-sidebar] .dialkit-panel-toolbar').click({ position: { x: 150, y: 13 } });
    await keysCheck('focus in the sidebar');

    // Space with the bar's own play button focused toggles once, not twice (the shortcut and the button's click).
    await toggle.focus();
    const wasLabel = await toggle.getAttribute('aria-label');
    await page.keyboard.press('Space');
    await page.waitForTimeout(50);
    assert.notEqual(await toggle.getAttribute('aria-label'), wasLabel, 'Space on the bar\'s play button toggles once');
    if ((await toggle.getAttribute('aria-label')) === 'Pause') await page.keyboard.press('Space');
    // Holding → steps a frame per key repeat.
    await page.mouse.click(box.x + box.width / 2, y);
    await page.locator('[data-dialstudio-sidebar] .dialkit-panel-toolbar').click({ position: { x: 150, y: 13 } });
    const held = Math.round((await drawnNextFrame()).time / FRAME);
    await page.keyboard.down('ArrowRight');
    await page.keyboard.down('ArrowRight');
    await page.keyboard.down('ArrowRight');
    await page.keyboard.up('ArrowRight');
    near((await drawnNextFrame()).time, (held + 3) * FRAME, 1e-9, 'holding → steps a frame per repeat');

    // A new duration keeps the time and whether it plays: tuning the length does not start over.
    await page.mouse.click(box.x + box.width / 4, y);
    const kept = (await drawnNextFrame()).time;
    await frame().evaluate(() => window.__setDuration(3));
    await until(async () => (await bar.locator('[data-playbar="time"]').innerText()).endsWith('3.00s'), 'the bar shows the new duration');
    assert.equal((await drawnNextFrame()).time, kept, 'a new duration keeps the time');
    assert.equal(await toggle.getAttribute('aria-label'), 'Play', 'and leaves it paused');
    await frame().evaluate(() => window.__setDuration(2));

    // On a control, the key is the control's: the page's own button, a slider in the sidebar.
    const before = (await drawnNextFrame()).time;
    await frame().locator('#own').focus();
    await pageKeys();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowRight');
    assert.deepEqual((await pageKeys()).filter((code) => /Space|Arrow/.test(code)), ['Space', 'up:Space', 'ArrowRight', 'up:ArrowRight'], 'keys on the page\'s button are the page\'s');
    assert.equal(await toggle.getAttribute('aria-label'), 'Play');
    await page.locator('[data-dialstudio-sidebar]').getByRole('slider', { name: 'Size' }).focus();
    await page.keyboard.press('ArrowRight');
    await until(async () => (await frame().locator('#size').innerText()) === '41', '→ on a sidebar slider moves the slider');
    assert.equal((await drawnNextFrame()).time, before, 'keys on controls leave the clock alone');
    console.log('  ✓ Space plays and pauses, ← → step a frame, from the stage and from the sidebar; controls keep their keys');
    await page.close();
  }

  // ---- Replay only (#58): no bar below the stage; the replay button is in the sidebar's title bar, and a change in
  // a Transition control replays once by itself. React and vanilla pages, same sidebar.
  const mod = /Mac/.test(await (async () => { const p = await browser.newPage(); const v = await p.evaluate(() => navigator.platform); await p.close(); return v; })()) ? 'Meta' : 'Control';
  const titleBarReplay = (scope) => scope.locator('.dialkit-panel-header [data-dialstudio-replay]');

  /** A page that can only replay, in the workbench. */
  async function replayOnly(pagePath, adapter) {
    const { page, frame } = await workbench(pagePath);
    const sidebar = page.locator('[data-dialstudio-sidebar]');
    const replay = titleBarReplay(sidebar);
    await replay.waitFor();
    const runs = async () => Number(await frame().locator('#runs').innerText());

    // 1. No play bar row below the stage: the stage fills the stage area.
    assert.equal(await page.locator('[data-dialstudio-playbar]').isVisible(), false, `${adapter}: no play bar below the stage`);
    const stageArea = await page.locator('.dialstudio-stage-area').boundingBox();
    const stage = await page.locator('iframe[data-dialstudio-stage]').boundingBox();
    near(stage.y + stage.height, stageArea.y + stageArea.height, 0.5, `${adapter}: the stage takes the whole height`);
    near(await frame().evaluate(() => innerHeight), stageArea.height, 0.5, `${adapter}: and so does the page's viewport`);

    // 2. The title bar's button replays, and stays put when another Subject is chosen.
    assert.equal(await replay.getAttribute('aria-label'), 'Replay', `${adapter}: the title bar's button is named in English`);
    await replay.click();
    await replay.click();
    await until(async () => (await runs()) === 2, `${adapter}: the title bar's replay calls the page's callback`);
    const where = await replay.boundingBox();
    await sidebar.locator('[data-subject="card"]').click();
    await until(async () => (await sidebar.getByRole('region', { name: 'Card', exact: true }).count()) === 1, `${adapter}: Card is shown`);
    const there = await replay.boundingBox();
    near(there.x, where.x, 0.5, `${adapter}: the replay button keeps its place across Subjects (x)`);
    near(there.y, where.y, 0.5, `${adapter}: the replay button keeps its place across Subjects (y)`);
    await replay.click();
    await until(async () => (await runs()) === 3, `${adapter}: and still replays`);
    await sidebar.locator('[data-subject="hero"]').click();

    // 5. A change in the Transition control replays once, when it is done: not while dragging.
    const motion = sidebar.locator('[data-dial-path="motion"]');
    // The pages share Subject files: an earlier run may have left the spring as an easing.
    await motion.getByRole('radio', { name: 'Time' }).click();
    await page.waitForTimeout(100);
    const bounce = motion.getByRole('slider', { name: 'Bounce' });
    await bounce.waitFor();
    let before = await runs();
    const box = await bounce.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.2, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width * (0.2 + i * 0.05), y);
    await page.waitForTimeout(100);
    assert.equal(await runs(), before, `${adapter}: no replay while dragging`);
    await page.mouse.up();
    await until(async () => (await runs()) === before + 1, `${adapter}: one replay when the drag lets go`);
    await page.waitForTimeout(100);
    assert.equal(await runs(), before + 1, `${adapter}: exactly one`);

    before = await runs();
    await motion.getByRole('radio', { name: 'Easing' }).click();
    await until(async () => (await runs()) === before + 1, `${adapter}: switching spring to easing replays once`);

    before = await runs();
    const ease = motion.getByRole('textbox', { name: 'Bézier coordinates' });
    await ease.click();
    // A curve this run has not used (the Subject files carry the last run's).
    await ease.fill(adapter === 'React' ? '0.2, 0, 0.2, 1' : '0.3, 0, 0.3, 1');
    await page.waitForTimeout(100);
    assert.equal(await runs(), before, `${adapter}: no replay while typing the curve`);
    await ease.press('Enter');
    await until(async () => (await runs()) === before + 1, `${adapter}: entering an easing curve replays once`);

    // Undo and redo that change a Transition value replay too: that is a change to see.
    before = await runs();
    await page.locator('.dialstudio-stage-area').click({ position: { x: 5, y: 5 } }).catch(() => {});
    await page.keyboard.press(`${mod}+z`);
    await until(async () => (await runs()) === before + 1, `${adapter}: undoing a Transition change replays`);
    await page.keyboard.press(`${mod}+Shift+z`);
    await until(async () => (await runs()) === before + 2, `${adapter}: redoing one too`);

    // An arrow key held on a Transition slider repeats: one replay once the keys stop, not one per repeat.
    await motion.getByRole('radio', { name: 'Time' }).click();
    await bounce.waitFor();
    await page.waitForTimeout(300);
    before = await runs();
    await bounce.focus();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.down('ArrowLeft');
      await page.waitForTimeout(30);
    }
    assert.equal(await runs(), before, `${adapter}: no replay while the key repeats`);
    await page.keyboard.up('ArrowLeft');
    await until(async () => (await runs()) === before + 1, `${adapter}: one replay after held keys`);
    await page.waitForTimeout(300);
    assert.equal(await runs(), before + 1, `${adapter}: exactly one after held keys`);

    // Another control does not replay by itself.
    before = await runs();
    const size = sidebar.locator('[data-dial-path="size"]').getByRole('slider');
    const sizeBox = await size.boundingBox();
    await page.mouse.click(sizeBox.x + sizeBox.width * 0.8, sizeBox.y + sizeBox.height / 2);
    await page.waitForTimeout(200);
    assert.equal(await runs(), before, `${adapter}: a change outside a Transition control does not replay`);
    await page.close();
  }
  await replayOnly('/replay.html', 'React');
  await replayOnly('/vanilla.html?replay', 'vanilla');
  console.log('  ✓ replay only: no bar below the stage; replay in the title bar, in place across Subjects; a Transition change replays once (React and vanilla)');

  // 3. No title bar button when the page has no replay, or has a clock (replay stays on the bar); no replay by itself then.
  {
    const { page, frame } = await workbench('/replay.html?none');
    const sidebar = page.locator('[data-dialstudio-sidebar]');
    await sidebar.locator('[data-dial-path="motion"]').waitFor();
    assert.equal(await titleBarReplay(sidebar).count(), 0, 'no replay: no title bar button');
    await sidebar.locator('[data-dial-path="motion"]').getByRole('radio', { name: 'Easing' }).click();
    await page.waitForTimeout(200);
    assert.equal(await frame().locator('#runs').innerText(), '0', 'no replay: nothing replays');
    await page.close();
  }
  {
    const { page, frame } = await workbench('');
    const sidebar = page.locator('[data-dialstudio-sidebar]');
    await sidebar.locator('[data-dial-path="motion"]').waitFor();
    assert.equal(await titleBarReplay(sidebar).count(), 0, 'a clock: no title bar button');
    assert.equal(await page.locator('[data-dialstudio-playbar] [data-playbar="replay"]').isVisible(), true, 'a clock: replay stays on the bar');
    await sidebar.locator('[data-dial-path="motion"]').getByRole('radio', { name: 'Easing' }).click();
    await page.waitForTimeout(200);
    assert.equal(await frame().evaluate(() => window.__replays), 0, 'a clock: a Transition change does not replay');
    await page.close();
  }
  console.log('  ✓ no title bar button and no replay by itself without replay or with a clock');

  // 4. Opened directly: the floating panel's title bar has the same button, and there is no replay-only floating bar.
  for (const [pagePath, adapter] of [['/replay.html', 'React'], ['/vanilla.html?replay', 'vanilla']]) {
    const page = await open(`${origin}${pagePath}`);
    const replay = titleBarReplay(page.locator('.dialkit-panel'));
    await replay.waitFor();
    assert.equal(await page.locator('[data-dialstudio-playbar]').isVisible(), false, `${adapter}, opened directly: no replay-only floating bar`);
    await replay.click();
    await until(async () => (await page.locator('#runs').innerText()) === '1', `${adapter}, opened directly: the panel's replay calls the page's callback`);
    await page.close();
  }
  {
    // Two Subjects in a floating panel, no replay and no timeline: the shell's title bar has no empty toolbar row.
    const page = await open(`${origin}/replay.html?none`);
    await page.locator('.dialkit-panel [data-dial-path="motion"]').waitFor();
    assert.equal(await page.locator('.dialkit-panel-header .dialkit-panel-toolbar').count(), 0, 'no empty toolbar row in the shell');
    await page.close();
  }
  console.log('  ✓ opened directly: replay in the floating panel\'s title bar, no floating bar (React and vanilla)');

  // ---- The clock in plain JavaScript ----
  {
    const { page, frame } = await workbench('/vanilla.html');
    const bar = page.locator('[data-dialstudio-playbar]');
    await bar.waitFor();
    assert.equal(await bar.getAttribute('data-mode'), 'clock');
    const pageTime = () => frame().evaluate(() => Number(document.getElementById('time').textContent));
    await until(async () => (await pageTime()) > 0.1, 'vanilla: the clock plays');
    const box = await bar.locator('[data-playbar="track"]').boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + 5, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) {
      const x = box.x + box.width * i / 11;
      await page.mouse.move(x, y);
      const drawn = await frame().evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(Number(document.getElementById('time').textContent)))));
      near(drawn, (x - box.x) / box.width * 2, 1e-3, `vanilla, move ${i}: the page draws the pointer's time in the next frame`);
    }
    await page.mouse.up();
    await page.locator('iframe[data-dialstudio-stage]').click({ position: { x: 300, y: 300 } });
    const before = await pageTime();
    await page.keyboard.press('ArrowRight');
    near(await pageTime(), (Math.round(before * 60) + 1) / 60, 1e-9, 'vanilla: → steps a frame');
    await bar.locator('[data-playbar="replay"]').click();
    assert.equal(await frame().evaluate(() => window.__replays), 1, 'vanilla: replay calls onReplay');
    assert.equal(await frame().evaluate(() => typeof window.__playbar.time), 'number', 'vanilla: the controller has the time');
    await frame().evaluate(() => window.__playbar.destroy());
    await until(async () => await bar.isHidden(), 'vanilla: destroy takes the bar away');
    console.log('  ✓ vanilla: createPlaybar, scrubbing followed, keys, replay, destroy');
    await page.close();
  }

  // ---- A page opened directly, outside the workbench: in development it draws the bar itself, floating at the
  // bottom of the window, and the keys work there too.
  {
    const page = await open(`${origin}/`);
    const bar = page.locator('[data-dialstudio-playbar]');
    await bar.waitFor();
    assert.equal(await bar.getAttribute('data-floating'), '', 'the bar floats');
    const box = await bar.boundingBox();
    const viewport = page.viewportSize();
    assert.ok(box.y + box.height <= viewport.height && box.y + box.height >= viewport.height - 40, 'at the bottom of the window');
    assert.ok(box.width < viewport.width, 'not across the whole window');
    const pageTime = () => page.evaluate(() => Number(document.getElementById('time').textContent));
    await page.mouse.click(10, 300);
    await page.keyboard.press('Space');
    assert.equal(await bar.locator('[data-playbar="toggle"]').getAttribute('aria-label'), 'Play', 'Space pauses the clock that started on its own');
    const before = await pageTime();
    await page.keyboard.press('ArrowRight');
    near(await pageTime(), (Math.round(before * 60) + 1) / 60, 1e-9, '→ steps a frame');
    const track = await bar.locator('[data-playbar="track"]').boundingBox();
    await page.mouse.click(track.x + track.width / 2, track.y + track.height / 2);
    near(await pageTime(), 1, 1e-3, 'a click on the track jumps');
    assert.deepEqual((await page.evaluate(() => window.__keys)).filter((code) => /Space|Arrow/.test(code)), [], 'the page does not also get the play bar\'s keys, keyup included');
    await page.close();
    console.log('  ✓ opened directly: a floating bar at the bottom of the window, keys and scrubbing');
  }

  // ---- Playback buttons in the sidebar fail in development, by key or by label (in code or in the Subject's file),
  // and say to use the play bar.
  for (const [name, expected] of [['key', 'replay'], ['code-label', 'go'], ['vanilla-key', 'pause'], ['file-label', 'go'], ['fine', null]]) {
    const page = await browser.newPage();
    const said = [];
    page.on('pageerror', (error) => said.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') said.push(message.text()); });
    await page.goto(`${origin}/buttons.html?case=${name}`);
    await page.waitForTimeout(300);
    const refusals = said.filter((text) => text.includes('play bar'));
    if (expected === null) {
      assert.deepEqual(said, [], `${name}: a button that only contains a playback word, and a slider named play, are fine`);
    } else {
      assert.ok(refusals.length > 0, `${name}: a playback button fails in development (said: ${JSON.stringify(said)})`);
      assert.match(refusals[0], new RegExp(`\\.${expected}\\b`), `${name}: the error names the button`);
      assert.match(refusals[0], /usePlaybar/, `${name}: and says what to use instead`);
    }
    await page.close();
  }
  console.log('  ✓ playback buttons refused in development: key, label in code, label in the file; React and vanilla');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Play bar passed');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
