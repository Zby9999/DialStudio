// Run after npm run build. Production carries only current values (Ticket #20), for a Vite project and a site with
// no bundler (Next.js: test-production-next-browser.mjs):
// - Vite: scripts/fixtures/production/vite, built with `vite build` and dialstudio/vite, with the package installed as
//   a project gets it (package.json and dist/, so its `production` export condition applies). The output holds
//   none of the workbench's code, and the page, served as plain files, shows the current values in its Subject file.
// - Bundler-free: scripts/fixtures/vanilla-host with the vendored browser build, served by a plain static server
//   (no `dialstudio serve`, no helper process): the page reads the same Subject file at run time, and draws no panel.
// DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { build } from 'vite';
import { CURRENT, bundleBytes, checkProductionPage, workbenchCodeIn, writeHeroFile } from './lib/production-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const { dialkit } = await import(path.join(root, 'dist/vite/index.js'));

const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });

/** Install the built package into `project` as npm would: package.json and dist/. */
function installPackage(project) {
  const pkg = path.join(project, 'node_modules/dialstudio');
  fs.mkdirSync(pkg, { recursive: true });
  fs.copyFileSync(path.join(root, 'package.json'), path.join(pkg, 'package.json'));
  fs.cpSync(path.join(root, 'dist'), path.join(pkg, 'dist'), { recursive: true });
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
/** A plain static server for `dir`, as a host serves a deployed site: no proxy, nothing injected. */
async function serveStatic(dir) {
  const server = http.createServer((req, res) => {
    let pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = path.join(dir, path.normalize(pathname));
    if (!file.startsWith(dir + path.sep)) return res.writeHead(403).end();
    fs.readFile(file, (error, body) => {
      if (error) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

// The production entries stand in for the development ones name for name, so a page builds the same either way.
for (const [dev, prod] of [['index.js', 'production/index.js'], ['vanilla/index.js', 'production/vanilla.js']]) {
  const names = async (file) => Object.keys(await import(path.join(root, 'dist', file))).sort();
  assert.deepEqual(await names(prod), await names(dev), `dist/${prod} exports what dist/${dev} does`);
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const servers = [];
try {
  // ---------- Vite ----------
  const vite = fs.mkdtempSync(path.join(scratch, 'production-vite-'));
  fs.cpSync(path.join(root, 'scripts/fixtures/production/vite'), vite, { recursive: true });
  installPackage(vite);
  writeHeroFile(vite);
  const out = path.join(vite, 'dist');
  await build({ root: vite, configFile: false, logLevel: 'warn', plugins: [dialkit()], build: { outDir: out } });
  assert.deepEqual(workbenchCodeIn(out), [], 'Vite: the production build holds none of the workbench\'s code');
  // The build carries values only: no defaults, declarations or structure from the Subject file.
  const js = fs.readdirSync(path.join(out, 'assets')).filter((name) => name.endsWith('.js')).map((name) => fs.readFileSync(path.join(out, 'assets', name), 'utf8')).join('\n');
  assert.ok(!js.includes('"declared"'), 'Vite: the Subject file\'s declaration is not in the build');
  console.log(`Vite production build: ${bundleBytes(out)} bytes of JS and CSS`);
  const viteServer = await serveStatic(out);
  servers.push(viteServer.server);
  const vitePage = await checkProductionPage(browser, viteServer.url, 'Vite');
  // The clock still plays in production: the page renders at a moving time.
  const t0 = Number(await vitePage.locator('#time').innerText());
  await vitePage.waitForTimeout(200);
  assert.ok(Number(await vitePage.locator('#time').innerText()) !== t0, 'Vite: the play bar\'s clock plays in production');
  // Built without the plugin, the page shows its defaults: the plugin is what puts the values in.
  const bare = path.join(vite, 'dist-bare');
  await build({ root: vite, configFile: false, logLevel: 'warn', build: { outDir: bare } });
  assert.deepEqual(workbenchCodeIn(bare), [], 'Vite without the plugin: still none of the workbench\'s code');
  const bareServer = await serveStatic(bare);
  servers.push(bareServer.server);
  const barePage = await browser.newPage();
  await barePage.goto(bareServer.url, { waitUntil: 'networkidle' });
  assert.equal(await barePage.locator('#size').innerText(), '40', 'Vite without the plugin: the defaults');
  await barePage.close();

  // ---------- bundler-free ----------
  const site = fs.mkdtempSync(path.join(scratch, 'production-vanilla-'));
  fs.cpSync(path.join(root, 'scripts/fixtures/vanilla-host'), site, { recursive: true });
  const vendor = path.join(site, 'vendor/dialstudio');
  fs.mkdirSync(vendor, { recursive: true });
  fs.copyFileSync(path.join(root, 'dist/vanilla/browser.global.js'), path.join(vendor, 'browser.global.js'));
  fs.copyFileSync(path.join(root, 'dist/vanilla/styles.css'), path.join(vendor, 'styles.css'));
  writeHeroFile(site);
  const siteServer = await serveStatic(site);
  servers.push(siteServer.server);
  const vanillaPage = await checkProductionPage(browser, siteServer.url, 'Bundler-free');
  // A change to the file is what the next visit shows: nothing was copied anywhere at build time.
  writeHeroFile(site, { size: 12, gap: 30 });
  await vanillaPage.reload({ waitUntil: 'networkidle' });
  assert.equal(await vanillaPage.locator('#size').innerText(), '12', 'Bundler-free: the page reads the Subject file at run time');
  // A Subject without a file keeps its defaults.
  fs.rmSync(path.join(site, 'dialstudio'), { recursive: true });
  await vanillaPage.reload({ waitUntil: 'networkidle' });
  assert.equal(await vanillaPage.locator('#size').innerText(), '40', 'Bundler-free: no file, the defaults');
  assert.notEqual(CURRENT.size, 40);
} finally {
  await browser.close();
  for (const server of servers) server.close();
}
console.log('✓ production builds carry only current values');
