// What every production page must be (Ticket #20), checked the same way for the Vite, Next.js and bundler-free
// fixtures. Each declares the Subject of host-checks.mjs (hero: size [40, 0, 100, 1], gap [8, 0, 32, 1]) and shows
// it in #size and #gap; the test gives it a Subject file whose current values differ from the defaults.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { heroFileText } from './host-checks.mjs';

/** Current values unlike the defaults (40, 8), so the page can only show them by reading the file. */
export const CURRENT = { size: 73, gap: 5 };

/** Write hero's Subject file, as the workbench leaves it, into a project's dialstudio/ folder. */
export function writeHeroFile(project, values = CURRENT) {
  const file = path.join(project, 'dialstudio/works/default/hero.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, heroFileText(values));
}

/**
 * Text only the workbench's code carries: the floating panel and play bar, the label check, the dev server's
 * Subject file bridge, the host page's path and the interface fonts. None may be in a production bundle.
 */
export const WORKBENCH_MARKERS = [
  'dialkit-panel',
  'dialstudio-playbar',
  'a CJK character counts 1',
  'dialstudio:subject-write',
  '__dialstudio',
  'fonts.googleapis.com',
  'Chakra',
  // Also catch stale bundles with retired workbench fonts.
  'Geist',
  'Curly',
];

/** Every text file under `dir` (JS, CSS, HTML) holding a workbench marker, as "file: marker". */
export function workbenchCodeIn(dir, { only = /\.(?:m?js|css|html)$/ } = {}) {
  const found = [];
  const walk = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (only.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf8');
        for (const marker of WORKBENCH_MARKERS) if (text.includes(marker)) found.push(`${path.relative(dir, full)}: ${marker}`);
      }
    }
  };
  walk(dir);
  return found;
}

/** Total bytes of the JS and CSS files under `dir`. */
export function bundleBytes(dir) {
  let total = 0;
  const walk = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(?:m?js|css)$/.test(entry.name)) total += fs.statSync(full).size;
    }
  };
  walk(dir);
  return total;
}

/**
 * Open `url` in a fresh page: it shows the file's current values, draws no panel or play bar, and asks nothing of
 * the workbench or a font service. Returns the page for further checks.
 */
export async function checkProductionPage(browser, url, label) {
  const page = await browser.newPage();
  const errors = [];
  const requests = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => requests.push(request.url()));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.locator('#size').waitFor();
  assert.equal(await page.locator('#size').innerText(), String(CURRENT.size), `${label}: the page shows the file's current size`);
  assert.equal(await page.locator('#gap').innerText(), String(CURRENT.gap), `${label}: the page shows the file's current gap`);
  assert.equal(await page.locator('.dialkit-root').count(), 0, `${label}: no floating panel or play bar is drawn`);
  const workbench = requests.filter((u) => /__dialstudio|fonts\.(?:googleapis|gstatic)\.com/.test(u));
  assert.deepEqual(workbench, [], `${label}: nothing is asked of the workbench or a font service`);
  assert.deepEqual(errors, [], `${label}: no page errors`);
  return page;
}

const root = path.resolve(import.meta.dirname, "../..");
/** Install the built package into `project` as npm would: package.json and dist/. */
export function installPackage(project) {
  const pkg = path.join(project, 'node_modules/mallestudio');
  fs.mkdirSync(pkg, { recursive: true });
  fs.copyFileSync(path.join(root, 'package.json'), path.join(pkg, 'package.json'));
  fs.cpSync(path.join(root, 'dist'), path.join(pkg, 'dist'), { recursive: true });
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
/** A plain static server for `dir`, as a host serves a deployed site: no proxy, nothing injected. */
export async function serveStatic(dir) {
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
