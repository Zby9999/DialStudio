// Screenshots of the showcase in the workbench, for checking that a change leaves the look as it was (#50):
// run it before and after, then compare the two folders pixel by pixel.
//
//   node scripts/screenshot-showcase.mjs <out-dir> [--root <checkout>] [--hide-subject <key>]
//   node scripts/screenshot-showcase.mjs --compare <dir-a> <dir-b>
//
// <checkout> (default: this one) must have a built dist/. The showcase is copied to a scratch folder with no
// current values, so every Subject is at its defaults. Light and dark come from the emulated system scheme and
// from the showcase's own theme switch. `--hide-subject` hides that Subject's initials button, so a page that
// gained a Subject can be compared with one that did not. Headless; nothing opens on screen.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const here = path.resolve(import.meta.dirname, '..');

/** Raster noise rather than a change: at most this many pixels, each off by at most this much in any channel. */
const NOISE = { pixels: 64, delta: 8 };

if (args[0] === '--compare') {
  const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
  const [a, b] = args.slice(1);
  const names = fs.readdirSync(a).filter((name) => name.endsWith('.png')).sort();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  let different = 0;
  for (const name of names) {
    const other = path.join(b, name);
    if (!fs.existsSync(other)) {
      console.log(`✗ ${name}: missing in ${b}`);
      different++;
      continue;
    }
    const count = await page.evaluate(async ([x, y]) => {
      const load = async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const [p, q] = await Promise.all([load(x), load(y)]);
      if (p.width !== q.width || p.height !== q.height) return -1;
      let n = 0;
      let most = 0;
      const box = [Infinity, Infinity, -1, -1];
      for (let i = 0; i < p.data.length; i += 4) {
        const delta = Math.max(...[0, 1, 2, 3].map((c) => Math.abs(p.data[i + c] - q.data[i + c])));
        if (delta > 0) {
          n++;
          most = Math.max(most, delta);
          const x = (i / 4) % p.width;
          const y = Math.floor(i / 4 / p.width);
          box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
        }
      }
      return n ? { n, most, text: `${n} pixels differ by up to ${most} in x ${box[0]}..${box[2]}, y ${box[1]}..${box[3]}` } : 0;
    }, [fs.readFileSync(path.join(a, name), 'base64'), fs.readFileSync(other, 'base64')]);
    // Two runs of the same code differ by a shade or two on antialiased rounded corners (raster noise); a real
    // change of colour, size or position moves pixels by much more.
    const noise = typeof count === 'object' && count.most <= NOISE.delta && count.n <= NOISE.pixels;
    console.log(count === 0 ? `✓ ${name}` : noise ? `✓ ${name}: raster noise only, ${count.text}` : `✗ ${name}: ${count === -1 ? 'sizes differ' : count.text}`);
    if (count !== 0 && !noise) different++;
  }
  await browser.close();
  console.log(different ? `${different} of ${names.length} differ` : `all ${names.length} identical`);
  process.exit(different ? 1 : 0);
}

const out = path.resolve(args[0] ?? '');
if (!args[0]) throw new Error('usage: screenshot-showcase.mjs <out-dir> [--root <checkout>] [--hide-subject <key>]');
const option = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const root = path.resolve(option('--root') ?? here);
const hideSubject = option('--hide-subject');

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || path.join(here, 'node_modules/playwright/index.mjs'));
const { createServer } = await import(path.join(here, 'node_modules/vite/dist/node/index.js'));

// The copy sits two levels below the checkout with dist/ beside it, so showcase/vite.config.ts finds ../dist and
// React, Motion and Vite resolve from the checkout's node_modules, as they do for the real showcase.
fs.mkdirSync(path.join(root, '.test-projects'), { recursive: true });
const scratch = fs.mkdtempSync(path.join(root, '.test-projects', 'showcase-shots-'));
fs.cpSync(path.join(root, 'showcase'), path.join(scratch, 'showcase'), { recursive: true, filter: (src) => !src.includes(`${path.sep}dialstudio${path.sep}works`) });
fs.rmSync(path.join(scratch, 'showcase', 'dialstudio', 'works'), { recursive: true, force: true });
fs.symlinkSync(path.join(root, 'dist'), path.join(scratch, 'dist'));

const server = await createServer({
  configFile: path.join(scratch, 'showcase', 'vite.config.ts'),
  logLevel: 'error',
  clearScreen: false,
  server: { host: '127.0.0.1', port: 0, strictPort: false },
});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');

const SHOTS = [
  { name: 'index-system-dark', page: '/', scheme: 'dark' },
  { name: 'index-system-light', page: '/', scheme: 'light' },
  { name: 'index-pinned-light', page: '/', scheme: 'dark', theme: 'light' },
  { name: 'index-pinned-dark', page: '/', scheme: 'light', theme: 'dark' },
  { name: 'index-collapsed-dark', page: '/', scheme: 'dark', collapse: true },
  { name: 'playbar-dark', page: '/playbar.html', scheme: 'dark' },
  { name: 'playbar-light', page: '/playbar.html', scheme: 'light' },
  { name: 'replay-dark', page: '/replay.html', scheme: 'dark' },
  { name: 'replay-light', page: '/replay.html', scheme: 'light' },
  { name: 'lone-light', page: '/lone.html', scheme: 'light' },
];

fs.mkdirSync(out, { recursive: true });
// Software raster: the GPU path antialiases rounded corners a shade differently from run to run.
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu', '--disable-gpu-rasterization', '--force-color-profile=srgb'] });
try {
  for (const shot of SHOTS) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: shot.scheme, deviceScaleFactor: 1 });
    if (shot.theme) await context.addInitScript((theme) => localStorage.setItem('dialstudio-showcase-theme', theme), shot.theme);
    // Every animation at its end and no caret, in both documents, so two runs draw the same frame.
    await context.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }';
        document.head.append(style);
      });
    });
    const page = await context.newPage();
    const query = shot.page === '/' ? '' : `?page=${encodeURIComponent(shot.page)}`;
    await page.goto(`${origin}/__dialstudio${query}`);
    const sidebar = page.locator('[data-dialstudio-sidebar] .dialkit-panel');
    await sidebar.first().waitFor();
    const frame = page.frames().find((f) => f !== page.mainFrame());
    // Clocks stopped at fixed times: the timeline dock and the play bar both run on requestAnimationFrame.
    await frame.evaluate(async () => {
      const timelines = window[Symbol.for('dialkit.v2.TimelineStore')];
      for (const timeline of timelines?.getTimelines() ?? []) {
        timelines.pause(timeline.id);
        timelines.seek(timeline.id, 1);
      }
      const playbar = window[Symbol.for('dialkit.v2.PlaybarStore')];
      if (playbar) {
        playbar.pause();
        playbar.seek(1);
      }
      await document.fonts.ready;
    });
    await page.evaluate(async (key) => {
      if (key) {
        const style = document.createElement('style');
        style.textContent = `[data-subject="${key}"] { display: none !important; }`;
        document.head.append(style);
      }
      document.activeElement?.blur?.();
      await document.fonts.ready;
    }, hideSubject);
    if (shot.collapse) await page.locator('.dialstudio-sidebar-toggle').click();
    await page.mouse.move(0, 0);
    // Two frames for everything to settle after the clocks stopped.
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, `${shot.name}.png`) });
    await context.close();
    console.log(`  ${shot.name}.png`);
  }
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(scratch, { recursive: true, force: true });
}
