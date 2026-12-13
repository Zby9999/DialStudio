// Run after npm run build. `dialstudio add` against a running page (Ticket #9): a Vite dev server with dialstudio/vite
// serves a copy of scripts/fixtures/cli-live, open in the workbench, driven headlessly. After one command the new
// control is in the sidebar with its label, hint and Section, nobody reloading anything; the same for a new Subject.
// (The fixture's modules accept no hot update, so Vite reloads the stage's page by itself; with React Fast Refresh it
// is a hot update instead. Either way the sidebar follows.) Then the same on a site with no bundler served by
// `dialstudio serve` (scripts/fixtures/vanilla-host), which reloads its pages when one of the site's files changes.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { dragSize, sizeSlider } from './lib/studio-workbench.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));
const cli = path.join(root, 'dist/writer/cli.js');

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'cli-add-'));
fs.cpSync(path.join(root, 'scripts/fixtures/cli-live'), project, { recursive: true });
const readFile = (subject) => JSON.parse(fs.readFileSync(path.join(project, 'dialstudio/works/default', `${subject}.json`), 'utf8'));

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
      { find: /^dialstudio\/styles\.css$/, replacement: dist('styles.css') },
      { find: /^dialstudio\/vanilla\/styles\.css$/, replacement: dist('vanilla/styles.css') },
      { find: /^dialstudio\/vanilla$/, replacement: dist('vanilla/index.js') },
      { find: /^dialstudio\/store$/, replacement: dist('store/index.js') },
      { find: /^dialstudio$/, replacement: dist('index.js') },
    ],
  },
});
await server.listen();
const base = server.resolvedUrls.local[0];

function dialstudio(...args) {
  return dialstudioIn(project, ...args);
}
function dialstudioIn(cwd, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, `dialstudio ${args.join(' ')} succeeds (${result.stderr})`);
  return result.stdout;
}
async function until(check, message, timeout = 10_000) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      if (await check()) return;
    } catch {}
    if (Date.now() > end) assert.fail(message);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const errors = [];
  const bench = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  bench.on('pageerror', (error) => errors.push(error.message));
  const sidebar = bench.locator('[data-dialstudio-sidebar]');
  const row = (subject, control) => sidebar.locator(`.dialkit-control[data-dial-panel="${subject}"][data-dial-path="${control}"]`);

  // React: a control into an existing Subject, in a new Section, with a hint.
  await bench.goto(new URL('__dialstudio', base).href);
  await row('hero', 'gap').waitFor();
  await until(() => readFile('hero').declared, 'the page wrote its Subject file');
  const out = dialstudio('add', 'hero.blur', 'slider', '2', '0', '10', '--label', '模糊', '--section', '效果', '--hint', '背景的模糊半径');
  assert.equal(out, 'added hero.blur slider 2 (0..10 step 0.1) "模糊" in section "效果" (main.js:8)\nin code: hero.blur\n');
  await until(() => row('hero', 'blur').count(), 'the new control is in the sidebar without a manual reload');
  const slider = sidebar.getByRole('slider', { name: '模糊', exact: true });
  await slider.waitFor();
  assert.equal(await slider.getAttribute('aria-valuenow'), '2', 'at its default');
  assert.equal(await row('hero', 'blur').getAttribute('title'), '背景的模糊半径', 'with its hint');
  const section = await row('hero', 'blur').evaluate((element) => element.parentElement.closest('.dialkit-folder:not(.dialkit-folder-root):not(.dialkit-folder-section)')
    ?.querySelector(':scope > .dialkit-folder-header .dialkit-folder-title')?.textContent ?? null);
  assert.equal(section, '效果', 'in its Section');
  await until(() => readFile('hero').declared.controls.blur, 'the page writes the declaration back');
  assert.deepEqual(readFile('hero').structure, { sections: [{ label: '效果', controls: ['blur'] }], controls: { blur: { label: '模糊', hint: '背景的模糊半径' } } }, 'the page keeps the structure the command wrote');
  // And the value is live at once.
  dialstudio('set', 'hero.blur', '4.5');
  await until(async () => (await slider.getAttribute('aria-valuenow')) === '4.5', 'set reaches the new control');

  // Vanilla: a control, then a new Subject beside the existing one, then a control in it.
  await bench.goto(new URL('__dialstudio?page=/vanilla.html', base).href);
  await row('card', 'radius').waitFor();
  await until(() => readFile('card').declared, 'the vanilla page wrote its Subject file');
  dialstudio('add', 'card.shadow', 'toggle', 'true', '--label', '阴影');
  await until(() => row('card', 'shadow').count(), 'the vanilla control is in the sidebar without a manual reload');
  await sidebar.getByText('阴影', { exact: true }).waitFor();

  assert.equal(dialstudio('add', 'panel', '--label', 'Panel', '--beside', 'card'), 'added Subject panel "Panel" (vanilla.js:6)\nadd controls: dialstudio add panel.<control> <type> ... --label <label>\n');
  await until(() => fs.existsSync(path.join(project, 'dialstudio/works/default/panel.json')) && readFile('panel').declared, 'the new Subject has a file');
  dialstudio('add', 'panel.size', 'slider', '10', '0', '20', '--label', '尺寸');
  await until(async () => {
    // Two Subjects now: pick the new one if the sidebar shows one at a time.
    const pick = bench.locator('[data-dialstudio-sidebar] [aria-label="Panel"], [data-dialstudio-sidebar] [title="Panel"]').first();
    if (await pick.count()) await pick.click();
    return row('panel', 'size').count();
  }, 'the new Subject\'s control is in the sidebar');
  await sidebar.getByRole('slider', { name: '尺寸', exact: true }).waitFor();

  // Two live Works share the React module. Add publishes one declaration,
  // while each Work supplies its own label and current value.
  fs.writeFileSync(path.join(project, 'dialstudio/studio.json'), JSON.stringify({
    works: ['day', 'night'].map(id => ({ id, title: id, url: '/' })),
  }));
  const night = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  night.on('pageerror', error => errors.push(error.message));
  const named = (id, key) => JSON.parse(fs.readFileSync(path.join(project, 'dialstudio/works', id, key + '.json'), 'utf8'));
  const source = () => fs.readFileSync(path.join(project, 'main.js'), 'utf8');
  const views = [[bench, 'day'], [night, 'night']];
  for (const [page, id] of views) {
    await page.goto(new URL('__dialstudio?work=' + id, base).href);
    await sizeSlider(page).waitFor();
    await until(() => named(id, 'hero').declared.controls.size, id + ' has a Hero file');
  }
  dialstudio('add', 'hero.glow', 'slider', '7', '0', '20', '1', '--label', '光晕', '--work', 'day');
  assert.match(source(), /glow: \[7, 0, 20, 1\]/);
  async function glow(page, id, key, label, value) {
    const control = page.getByRole('slider', { name: label, exact: true });
    await control.waitFor({ timeout: 10000 });
    await until(async () => {
      const subject = named(id, key);
      return subject.declared.controls.glow?.type === 'slider' && subject.defaults.glow === 7 &&
        subject.values.glow === value && Number(await control.getAttribute('aria-valuenow')) === value;
    }, id + ' ' + key + ' shows ' + label + ' at ' + value + ' in the sidebar and file');
    assert.equal(named(id, key).structure?.controls?.glow?.label, label === 'Glow' ? undefined : label);
  }
  await glow(bench, 'day', 'hero', '光晕', 7);
  await glow(night, 'night', 'hero', 'Glow', 7);
  const daySize = await dragSize(bench, 0.76);
  await until(() => named('day', 'hero').values.size === daySize, 'day kept the drag');
  dialstudio('set', 'hero.glow', '17', '--work=day');
  dialstudio('batch', '--work=night', JSON.stringify([['label', 'hero.glow', '夜光'], ['set', 'hero.glow', '9']]));
  await glow(bench, 'day', 'hero', '光晕', 17);
  await glow(night, 'night', 'hero', '夜光', 9);

  // Copy starts with the selected Work's data. The other Work registers
  // the new declaration at its defaults, without inheriting either label.
  dialstudio('copy', 'hero', 'shadow', '--label', 'Shadow', '--work=day');
  assert.match(source(), /id: 'shadow'/);
  for (const [page, id] of views) {
    const pick = page.locator('[data-dialstudio-subjects] [data-subject="shadow"]');
    await pick.hover();
    await pick.click();
    const day = id === 'day';
    await glow(page, id, 'shadow', day ? '光晕' : 'Glow', day ? 17 : 7);
    const expected = day ? daySize : 40;
    assert.equal(Number(await sizeSlider(page).getAttribute('aria-valuenow')), expected);
    assert.equal(named(id, 'shadow').values.size, expected);
    assert.equal(named(id, 'hero').values.glow, day ? 17 : 9);
    assert.equal(named(id, 'hero').structure.controls.glow.label, day ? '光晕' : '夜光');
    assert.equal(Number(await page.frameLocator('iframe[data-dialstudio-stage]').locator('#size').innerText()), expected);
  }
  const copySize = await dragSize(night, 0.16);
  await until(() => named('night', 'shadow').values.size === copySize, 'the copy keeps independent edits');
  assert.equal(named('night', 'hero').values.size, 40);
  assert.equal(named('day', 'shadow').values.size, daySize);
  assert.equal(Number(await sizeSlider(bench).getAttribute('aria-valuenow')), daySize);
  await night.close();
  console.log('Named Add and Copy share declarations across two workbenches and isolate labels and current values on disk.');

  // A site with no bundler, served by `dialstudio serve`: no hot update, the page reloads itself.
  const site = fs.mkdtempSync(path.join(scratch, 'cli-add-site-'));
  fs.cpSync(path.join(root, 'scripts/fixtures/vanilla-host'), site, { recursive: true });
  const vendor = path.join(site, 'vendor/dialstudio');
  fs.mkdirSync(vendor, { recursive: true });
  fs.copyFileSync(path.join(root, 'dist/vanilla/browser.global.js'), path.join(vendor, 'browser.global.js'));
  fs.copyFileSync(path.join(root, 'dist/vanilla/styles.css'), path.join(vendor, 'styles.css'));
  const serve = spawn(process.execPath, [cli, 'serve'], { cwd: site, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  serve.stdout.on('data', (chunk) => { output += chunk; });
  serve.stderr.on('data', (chunk) => { output += chunk; });
  try {
    await until(() => /Workbench: (\S+)/.test(output), `dialstudio serve did not start:\n${output}`);
    await bench.goto(/Workbench: (\S+)/.exec(output)[1]);
    await row('hero', 'size').waitFor();
    await until(() => fs.existsSync(path.join(site, 'dialstudio/works/default/hero.json')), 'the site\'s Subject has a file');
    const siteOut = dialstudioIn(site, 'add', 'hero.blur', 'slider', '2', '0', '10', '--label', '模糊');
    assert.equal(siteOut, 'added hero.blur slider 2 (0..10 step 0.1) "模糊" (app.js:3)\nin code: hero.values.blur\n');
    await until(() => row('hero', 'blur').count(), 'the bundler-free page reloads and its new control is in the sidebar');
    await sidebar.getByRole('slider', { name: '模糊', exact: true }).waitFor();
  } finally {
    serve.kill('SIGTERM');
    await new Promise((resolve) => (serve.exitCode !== null ? resolve() : serve.on('exit', resolve)));
    fs.rmSync(site, { recursive: true, force: true });
  }

  assert.deepEqual(errors, [], 'no page errors');
  console.log('Command line, live add: a React control (with Section and hint), a vanilla control, a new Subject and a control on a site with no bundler appear in the sidebar without a manual reload');
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(project, { recursive: true, force: true });
}
