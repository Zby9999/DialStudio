// What every host must do with the workbench and the Subject files (Ticket #19), checked the same way
// for the Next.js and the bundler-free fixtures. Each fixture declares the same Subject:
//   hero "Hero": size [40, 0, 100, 1], gap [8, 0, 32, 1]
// with the page showing them in #size and #gap, and `window.__load` set once per full load.
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

/** The Subject file every host writes for `hero` (the Vite fixture of test-cli-browser.mjs checks the same text). */
export function heroFileText(values) {
  const file = {
    values,
    defaults: { size: 40, gap: 8 },
    declared: {
      label: 'Hero',
      controls: {
        size: { type: 'slider', min: 0, max: 100, step: 1 },
        gap: { type: 'slider', min: 0, max: 32, step: 1 },
      },
    },
  };
  return JSON.stringify(file, null, 2) + '\n';
}

export async function until(check, message, timeout = 8000) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      if (await check()) return;
    } catch {}
    if (Date.now() > end) assert.fail(message);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** Run `mallestudio <args>` in `cwd` with the built CLI; it must succeed. */
export function dialstudio(cli, cwd, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, `mallestudio ${args.join(' ')} succeeds (${result.stderr})`);
  return result.stdout;
}

/** Adjacent CLI processes can finish inside one directory notification on macOS.
 * Leave the server's event loop free just as it is for commands from a shell. */
export async function checkSuccessiveSets({ bench, project, cli, gap, original }) {
  const key = /Mac/.test(await bench.evaluate(() => navigator.platform)) ? 'Meta' : 'Control';
  const values = [4, 15, 21, 9, 17];
  const file = path.join(project, 'dialstudio/works/default/hero.json');
  const reached = value => until(async () =>
    (await gap()) === value && JSON.parse(fs.readFileSync(file, 'utf8')).values.gap === value,
    `separate commands must reach gap ${value} in order`);
  await reached(original);
  for (const value of values) {
    await promisify(execFile)(process.execPath, [cli, 'set', 'hero.gap', String(value)], { cwd: project });
  }
  await reached(values.at(-1));
  for (const value of [original, ...values.slice(0, -1)].reverse()) {
    await bench.keyboard.press(`${key}+z`);
    await reached(value);
  }
}

/**
 * The page opened through the host's dev server (directly and in the workbench): the Subject file appears on load,
 * the sidebar drives the page and keeps the value in the file, `mallestudio set` reaches the running page without a
 * reload, the values come back after a reload, and the file's text is the same as on every other host.
 */
export async function checkHost({ browser, origin, project, cli, host }) {
  const errors = [];
  const file = path.join(project, 'dialstudio/works/default/hero.json');
  const text = () => fs.readFileSync(file, 'utf8');
  const values = () => JSON.parse(text()).values;

  // The page alone: it draws its own panel and gives its Subject a file.
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', (error) => errors.push(`page: ${error.message}`));
  await page.goto(`${origin}/`);
  await until(async () => (await page.locator('#size').innerText()) === '40', `${host}: the page shows the default`, 30_000);
  await until(() => fs.existsSync(file) && JSON.parse(text()).declared, `${host}: the page wrote the Subject file on load`);
  assert.equal(text(), heroFileText({ size: 40, gap: 8 }), `${host}: the Subject file on load`);
  await page.getByRole('slider', { name: 'Size', exact: true }).waitFor();
  await page.close();

  // The workbench: the page in the stage, its controls in the sidebar, no floating panel in the stage.
  const bench = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  bench.on('pageerror', (error) => errors.push(`workbench: ${error.message}`));
  await bench.goto(`${origin}/__dialstudio`);
  const stage = bench.frameLocator('iframe[data-dialstudio-stage]');
  const sidebar = bench.locator('[data-dialstudio-sidebar]');
  const shown = async (id) => Number(await stage.locator(`#${id}`).innerText());
  await until(async () => (await shown('size')) === 40, `${host}: the page runs in the stage`, 30_000);
  const slider = sidebar.getByRole('slider', { name: 'Size', exact: true });
  await slider.waitFor({ timeout: 15_000 });
  assert.equal(await stage.locator('.dialkit-root').count(), 0, `${host}: the page in the stage draws no panel of its own`);
  const stageBox = await bench.locator('iframe[data-dialstudio-stage]').boundingBox();
  const sideBox = await sidebar.boundingBox();
  assert.ok(stageBox.x + stageBox.width <= sideBox.x + 1, `${host}: the sidebar is beside the stage, not over it`);
  const stageFrame = async () => (await bench.locator('iframe[data-dialstudio-stage]').elementHandle()).contentFrame();
  const load = await (await stageFrame()).evaluate(() => window.__load);

  // Drag in the sidebar: the page follows, the file keeps the value.
  const track = await slider.boundingBox();
  const y = track.y + track.height / 2;
  await bench.mouse.move(track.x + track.width * 0.4, y);
  await bench.mouse.down();
  await bench.mouse.move(track.x + track.width * 0.75, y, { steps: 12 });
  await bench.mouse.up();
  const dragged = Number(await slider.getAttribute('aria-valuenow'));
  assert.ok(dragged > 60, `${host}: the drag moved Size (now ${dragged})`);
  await until(async () => (await shown('size')) === dragged, `${host}: the page follows the sidebar`);
  await until(() => values().size === dragged, `${host}: the drag is kept in the file`);

  // `mallestudio set` reaches the running page: no reload, the sidebar follows, the file holds it.
  const started = Date.now();
  assert.equal(dialstudio(cli, project, 'set', 'hero.gap', '20'), 'hero.gap 8 → 20\n');
  await until(async () => (await shown('gap')) === 20, `${host}: the page in the stage follows the command`);
  const latency = Date.now() - started;
  await until(async () => (await sidebar.getByRole('slider', { name: 'Gap', exact: true }).getAttribute('aria-valuenow')) === '20', `${host}: the sidebar follows the command`);
  dialstudio(cli, project, 'set', 'hero.size', '70');
  await until(async () => (await shown('size')) === 70, `${host}: the page follows the second command`);
  assert.equal(await (await stageFrame()).evaluate(() => window.__load), load, `${host}: no reload of the page`);
  // Give the page a moment: it must not write anything back over the command's values.
  await bench.waitForTimeout(400);
  assert.equal(text(), heroFileText({ size: 70, gap: 20 }), `${host}: the file's text, as on every host`);
  await checkSuccessiveSets({ bench, project, cli, gap: () => shown('gap'), original: 20 });

  // A reload of the workbench brings the kept values back.
  await bench.reload();
  await until(async () => (await shown('size')) === 70 && (await shown('gap')) === 20, `${host}: the values come back after a reload`, 30_000);
  await until(async () => (await sidebar.getByRole('slider', { name: 'Size', exact: true }).getAttribute('aria-valuenow')) === '70', `${host}: the sidebar comes back with the kept value`, 15_000);

  assert.deepEqual(errors, [], `${host}: no page errors`);
  return { bench, latency, errors };
}

/** Hold a page's change channel back from the dev server until `release()`: an EventSource request (the dev proxy) or a WebSocket (Vite's HMR). */
export async function holdChannel(page, kind) {
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  if (kind === 'events') {
    await page.route('**/__dialstudio/events', async (route) => {
      await released;
      await route.continue();
    });
  } else {
    // The page's socket opens at once; the server side connects only on release. What the page sends meanwhile
    // waits and goes in order, as it would on a socket still connecting.
    await page.routeWebSocket(() => true, (ws) => {
      const waiting = [];
      let server = null;
      ws.onMessage((message) => (server ? server.send(message) : waiting.push(message)));
      released.then(() => {
        server = ws.connectToServer();
        for (const message of waiting.splice(0)) server.send(message);
      });
    });
  }
  return release;
}

/**
 * Issue #54: a Subject file changes after the page read it but before its change channel connected, so the change
 * event goes out to every page but this one. Once connected, the page must show what is on disk. And a change the
 * page made itself meanwhile, not yet on disk, stays the page's: it is not taken back to the file's older value.
 */
export async function checkChangeBeforeConnect({ browser, url, file, host, kind }) {
  const errors = [];
  const values = () => JSON.parse(fs.readFileSync(file, 'utf8')).values;
  const setOnDisk = (size) => {
    const current = JSON.parse(fs.readFileSync(file, 'utf8'));
    current.values.size = size;
    fs.writeFileSync(file, JSON.stringify(current, null, 2) + '\n');
  };
  const shown = (p) => p.locator('#size').innerText().then(Number);
  const openPage = async (hold) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on('pageerror', (error) => errors.push(`${host}: ${error.message}`));
    const release = hold ? await holdChannel(page, kind) : null;
    await page.goto(url);
    await page.locator('#size').waitFor({ timeout: 30_000 });
    return { page, release };
  };
  // A page connected all along: once it shows a change, the change event has gone out.
  const { page: observer } = await openPage(false);
  const start = values().size;
  await until(async () => (await shown(observer)) === start, `${host}: the observer shows the file`, 30_000);

  // The file changes while the page is not connected yet.
  const { page, release } = await openPage(true);
  // Next.js renders the defaults on the server first; the page shows the file once it has hydrated.
  await until(async () => (await shown(page)) === start, `${host}: the held page read the file on load`, 30_000);
  // Any value other than the one the page read.
  const changed = start === 33 ? 34 : 33;
  setOnDisk(changed);
  await until(async () => (await shown(observer)) === changed, `${host}: the change event went out`);
  // Time for a stray event to arrive, were the page connected after all.
  await page.waitForTimeout(200);
  assert.equal(await shown(page), start, `${host}: the held page did not hear about it`);
  release();
  await until(async () => (await shown(page)) === changed, `${host}: once connected, the page shows what is on disk (${changed})`);
  await page.close();

  // The file changes, and the page, not connected yet, changes the value itself from what it read: the page's change
  // is the newer one and stays, on the page and in the file.
  const second = await openPage(true);
  await until(async () => (await shown(second.page)) === changed, `${host}: the second held page read the file on load`, 30_000);
  const theirs = 7;
  setOnDisk(theirs);
  await until(async () => (await shown(observer)) === theirs, `${host}: the second change event went out`);
  await second.page.getByRole('slider', { name: 'Size', exact: true }).focus();
  await second.page.keyboard.press('ArrowRight');
  const mine = changed + 1;
  assert.equal(await shown(second.page), mine, `${host}: the page changed the value itself`);
  // Longer than the page's write interval (200 ms): its write has gone out (Vite: waits in the held socket).
  await second.page.waitForTimeout(400);
  second.release();
  await until(() => values().size === mine, `${host}: the file ends with the page's own change (${mine})`);
  await until(async () => (await shown(observer)) === mine, `${host}: the observer follows the page's change`);
  await second.page.waitForTimeout(400);
  assert.equal(await shown(second.page), mine, `${host}: the page's own change is not taken back`);
  assert.equal(values().size, mine, `${host}: nor in the file`);
  await second.page.close();
  await observer.close();
  assert.deepEqual(errors, [], `${host}: no page errors`);
}

/**
 * Retired values (issue #74), end to end on a running dev server. The page is tuned with `mallestudio set`, then the
 * code loses the size control (`withoutSize`), an agent sets another value (`other`, when the Subject has one) at the
 * same moment, and the page is reloaded: size no longer applies or shows, its value waits under `retired` in the file,
 * and the agent's value is kept. Then the code declares size again over a narrower range (`narrowed`): after a reload the page and the sidebar
 * have the tuned value back, clamped (Ticket #6), and `retired` is gone. The code is left as it was. The dev server must
 * reload (or hot-update) the page by itself when the code changes; each reload here is opened again only after that.
 */
export async function checkRetired({ browser, url, project, cli, code, withoutSize, narrowed, other, host }) {
  const file = path.join(project, 'dialstudio/works/default/hero.json');
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const original = fs.readFileSync(code, 'utf8');
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const open = async () => {
    await page.goto(url);
    await page.locator('#size').waitFor();
  };
  const shown = () => page.locator('#size').innerText();
  // The dev server reloads every open page as the code changes. Wait for this page to run the new code before opening
  // it again: a goto made while this page's own reload is still to come is cut short by it. The file does not say
  // when that is, since another page left open (a workbench) may run the new code and write the file first.
  const reloaded = (expected) => until(async () => (await shown()) === expected, `${host}: the dev server reloads the page with the new code`, 15_000);
  const slider = page.getByRole('slider', { name: 'Size', exact: true });
  try {
    await open();
    dialstudio(cli, project, 'set', 'hero.size', '70');
    await until(async () => (await shown()) === '70', `${host}: the page follows the set`);

    fs.writeFileSync(code, withoutSize(original));
    if (other) dialstudio(cli, project, 'set', `hero.${other.key}`, String(other.value));
    await reloaded('undefined');
    await until(() => !('size' in read().values), `${host}: the page running the new code takes size out of the values`, 15_000);
    await open();
    await until(async () => (await shown()) === 'undefined', `${host}: the page no longer has a size`);
    assert.equal(await slider.count(), 0, `${host}: the panel does not show it`);
    if (other) await until(() => read().values[other.key] === other.value, `${host}: the agent's value set meanwhile is kept`);
    assert.deepEqual(read().retired, { size: { value: 70, default: 40, control: { type: 'slider', min: 0, max: 100, step: 1 } } }, `${host}: size is retired with its default and range`);
    assert.match(dialstudio(cli, project, 'list', 'hero'), /\n  retired size( "[^"]*")? = 70 \(default 40\) slider 0\.\.100 step 1\n/, `${host}: list shows it`);

    fs.writeFileSync(code, narrowed(original));
    await reloaded('60');
    await open();
    await until(async () => (await shown()) === '60', `${host}: declared again, size comes back clamped to the new range`);
    assert.equal(await slider.getAttribute('aria-valuenow'), '60', `${host}: the panel shows it`);
    await until(() => read().values.size === 60 && !('retired' in read()), `${host}: the file has it as a value again, and nothing retired`);
    assert.deepEqual(errors, [], `${host}: no page errors`);
  } finally {
    fs.writeFileSync(code, original);
    await page.close();
  }
}
