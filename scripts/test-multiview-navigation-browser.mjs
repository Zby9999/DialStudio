// Timeline editing and nested navigation must not consume each other's Back action.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { dialkit } from '../dist/vite/index.js';
import { dialstudio, until } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'multiview-nav-'));
const works = [
  { id: 'card', title: 'Card', url: '/index.html' },
  { id: 'account', title: 'Account', url: '/account.html' },
];
let browser, vite;
try {
  fs.mkdirSync(path.join(project, 'dialstudio'));
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({ works }));
  // The two shipped timeline examples, with a real in-page link in the vanilla site.
  const vanilla = fs.readFileSync(path.join(root, 'examples/vanilla/index.html'), 'utf8');
  fs.writeFileSync(path.join(project, 'index.html'), vanilla.replaceAll('../../dist/vanilla/', './')
    .replace('background: #161616', 'background: #ad2430')
    .replace('<main>', '<main><a href="#card">Jump to card</a>'));
  for (const asset of ['browser.global.js', 'styles.css']) {
    fs.copyFileSync(path.join(root, 'dist/vanilla', asset), path.join(project, asset));
  }
  const react = fs.readFileSync(path.join(root, 'example/src/Timeline1.tsx'), 'utf8');
  // The example's optional portrait is absent from the checkout.
  fs.writeFileSync(path.join(project, 'account.tsx'), react.replace('<img src="/account-portrait.png" alt="" />', '') + `
    import { createRoot } from 'react-dom/client';
    createRoot(document.getElementById('root')).render(<Timeline1 />);
  `);
  fs.writeFileSync(path.join(project, 'account.html'), `<!doctype html><link rel="stylesheet" href="styles.css">
    <div id="root"></div><script type="module" src="/account.tsx"></script>`);
  vite = await createServer({ root: project, configFile: false, logLevel: 'error',
    plugins: [dialkit()], server: { host: '127.0.0.1', port: 0 },
    resolve: { alias: [{ find: /^mallestudio$/, replacement: path.join(root, 'dist/index.js') }] } });
  await vite.listen();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 960 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const address = vite.resolvedUrls.local[0] + '__dialstudio';
  const board = page.getByRole('region', { name: 'Multiview' });
  const tile = name => board.getByRole('button', { name, exact: true });
  const stage = page.frameLocator('iframe.dialstudio-stage');
  const back = page.getByRole('button', { name: 'Back to Multiview' });
  await page.goto(address);
  const results = [];
  for (const [title, expected] of [['Card', [173, 36, 48]], ['Account', [251, 246, 233]]]) {
    const image = await tile(title).locator('img').screenshot();
    const rgb = await page.evaluate(async bytes => {
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      return [...ctx.getImageData(0.94 * bitmap.width, 0.96 * bitmap.height, 1, 1).data].slice(0, 3);
    }, new Uint8Array(image));
    console.log(title, 'bottom of Cover RGB', rgb, 'expected', expected);
    results.push([title + ' Cover excludes dock', rgb.every((v, i) => Math.abs(v - expected[i]) < 5)]);
  }
  for (const [title, clipName] of [['Card', 'Edit Move'], ['Account', 'Edit Portrait']]) {
    await page.goto(address);
    await tile(title).click();
    const clip = stage.getByRole('button', { name: clipName, exact: true });
    const dock = stage.locator('.dialkit-timeline');
    const show = page.getByRole('button', { name: 'Show timeline' });
    await back.waitFor();
    await stage.locator('main, #root > *').first().waitFor();
    assert.equal(await dock.isVisible(), false, title + ' starts unobstructed');
    await show.click();
    await dock.waitFor();
    await clip.click();
    const close = stage.getByRole('button', { name: 'Close editor' });
    await until(() => close.evaluate(el => el === el.ownerDocument.activeElement), 'Close editor takes focus');
    await page.keyboard.press('Escape');
    await close.waitFor({ state: 'hidden' });
    // A history traversal can finish after focus has briefly returned to the clip.
    await page.waitForTimeout(250);
    const kept = await back.isVisible() && await clip.evaluate(el => el === el.ownerDocument.activeElement);
    results.push([title + ' Escape restores clip in stage', kept]);
    if (title === 'Card') await stage.getByRole('button', { name: 'Play timeline', exact: true }).click();
    await page.getByRole('button', { name: 'Hide timeline' }).click();
    await dock.waitFor({ state: 'hidden' });
    await show.waitFor();
    if (title === 'Card') {
      const card = stage.locator('#card');
      const x = (await card.boundingBox()).x;
      await until(async () => (await card.boundingBox()).x > x + 5, 'card moves with its dock hidden');
      await show.click();
      await stage.getByRole('button', { name: 'Pause timeline' }).click();
      await page.getByRole('button', { name: 'Hide timeline' }).click();
      await stage.getByRole('button', { name: 'Reset values' }).click();

      const radius = page.getByRole('slider', { name: 'Radius', exact: true });
      const cli = action => dialstudio(path.join(root, 'dist/writer/cli.js'), project, action, 'vanilla-card', '--work', 'card');
      await radius.waitFor();
      cli('archive');
      await radius.waitFor({ state: 'hidden' });
      await show.click();
      await clip.waitFor();
      await page.getByRole('button', { name: 'Hide timeline' }).click();
      await dock.waitFor({ state: 'hidden' });
      assert.equal(await page.getByRole('complementary').getByRole('slider').count(), 0);
      cli('restore');
      await radius.waitFor();
      results.push(['Timeline accessible with every Subject archived', await show.isVisible()]);
    }
  }
  for (const action of ['Back', 'Escape']) {
    await page.goto(address);
    await tile('Card').click();
    await stage.getByRole('link', { name: 'Jump to card' }).click();
    await until(() => page.frames().some(f => f.url().endsWith('index.html#card')), 'the stage followed the link');
    if (action === 'Back') await back.click();
    else await page.keyboard.press('Escape');
    await board.waitFor();
    results.push([action + ' returns after fragment navigation', await board.isVisible() &&
      await tile('Card').evaluate(el => el === document.activeElement)]);
  }
  console.log(results, errors);
  assert.deepEqual(errors, []);
  assert.deepEqual(results.filter(([, passed]) => !passed), []);
} finally {
  await browser?.close();
  await vite?.close();
  fs.rmSync(project, { recursive: true, force: true });
}
