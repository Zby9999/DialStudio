// The suite discovers scripts/test-*.mjs. Use a disposable site and HOME for every installer call.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { startDevProxy } from '../dist/host/index.js';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'doctor-'));
const root = path.join(scratch, 'proofs', 'optics');
const env = { ...process.env, HOME: scratch, CODEX_HOME: path.join(scratch, '.codex'),
  CLAUDE_CONFIG_DIR: path.join(scratch, '.claude'), PI_CODING_AGENT_DIR: path.join(scratch, '.pi') };
const cli = (...args) => promisify(execFile)(process.execPath, [path.resolve('dist/writer/cli.js'), ...args], { cwd: root, env });
const write = (name, text) => fs.writeFileSync(path.join(root, name), text);
async function doctor(ok, ...args) {
  const result = await cli('doctor', '--root', root, '--json', ...args).catch(error => error);
  assert.equal(result.code ?? 0, ok ? 0 : 1, result.stdout + result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.ok, ok);
  return report.findings;
}

// Static deployment with an HTML fallback, including requests for missing JS.
const site = createServer((req, res) => {
  if (req.url === '/__dialstudio') {
    res.setHeader('Content-Type', 'text/html');
    res.end('<div id="dialstudio-workbench"></div><script type="module" src="/__dialstudio/browser.js"></script>');
  } else if (req.url === '/browser.js') {
    res.setHeader('Content-Type', 'text/javascript');
    res.end(fs.readFileSync('dist/vanilla/browser.global.js'));
  } else {
    res.setHeader('Content-Type', 'text/html');
    res.end('<script src="/browser.js"></script>');
  }
});
let server, browser;
try {
  fs.mkdirSync(path.join(root, 'dialstudio/works/default'), { recursive: true });
  write('index.html', `<!doctype html><head><style>
#panel .dialkit-panel-toolbar { display: none }
#panel { --dial-slate-900: black }
</style></head><body><aside id="panel"></aside><script src="studio.js"></script>`);
  write('studio.js', `DialKit.createDialRoot({target: document.querySelector('#panel'),
  mode: 'inline', productionEnabled: true});
if (!window.frameElement?.hasAttribute('data-dialstudio-preview')) localStorage.getItem('optics');`);
  write('old.tsx', `import { DialRoot } from 'dialstudio';
export const App = () => <DialRoot mode="inline" />;`);
  const red = await doctor(false);
  for (const [id, file, line] of [
    ['project-skill', '.agents/skills/mallestudio/SKILL.md', 1], ['project-skill', '.claude/skills/mallestudio/SKILL.md', 1],
    ['project-entry', 'AGENTS.md', 1], ['host', 'index.html', 1], ['toolbar', 'index.html', 2], ['palette', 'index.html', 3],
    ['inline-root', 'studio.js', 2], ['private-frame', 'studio.js', 3], ['storage', 'studio.js', 3],
    ['legacy-import', 'old.tsx', 1], ['inline-root', 'old.tsx', 2],
  ]) assert.ok(red.some(f => f.id === id && f.file === file && f.line === line && f.status === (id === 'storage' ? 'warn' : 'error')), JSON.stringify(red));
  console.log('Optics red:', red.filter(f => f.status === 'error').map(f => f.id));
  fs.unlinkSync(path.join(root, 'old.tsx'));
  write('index.html', '<!doctype html><html><head></head><body><main>Plate</main><script src="studio.js"></script></body></html>');
  write('studio.js', `// DialKit.createDialRoot({ mode: 'inline' })
document.querySelector('main').dataset.hosted = DialKit.isInWorkbench();
DialKit.createDialKit('Plate', { size: [5, 0, 10] }, { id: 'plate' });
DialKit.createDialRoot();`);
  await cli('init', '--no-start');
  const wired = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  write('styles.css', "/* @import 'dialstudio/styles.css'; */\n@import 'dialstudio/styles.css';");
  for (const [asset, unrelated] of [['browser.global.js', 'https://other.test/browser.global.js'], ['styles.css', '/styles.css']]) {
    write('index.html', wired.replace('vendor/mallestudio/' + asset, unrelated));
    const findings = await doctor(false);
    assert.ok(findings.some(f => f.id === 'host' && f.status === 'error' && f.message.includes(asset)));
    assert.deepEqual(findings.filter(f => f.id === 'legacy-import').map(f => f.line), [2]);
  }
  write('index.html', wired);
  fs.unlinkSync(path.join(root, 'styles.css'));
  // A migration can leave the old files on disk. Only a tag loading them is an error.
  fs.mkdirSync(path.join(root, 'vendor/dialstudio'));
  write('vendor/dialstudio/styles.css', '.dialkit-root { --dial-slate-900: black }');
  write('index.html', wired + '\n<script src="vendor/dialstudio/browser.global.js"></script>');
  assert.ok((await doctor(false)).some(f => f.id === 'host' && f.line === wired.split('\n').length + 1));
  write('index.html', wired);
  const offline = await doctor(true);
  assert.ok(offline.some(f => f.id === 'live' && f.status === 'warn'));
  assert.ok(offline.some(f => f.id === 'user-skill' && f.status === 'warn'));
  write('dialstudio/works/default/one.json', '{}');
  write('dialstudio/works/default/two.json', '{}');
  assert.ok((await doctor(true)).some(f => f.id === 'works' && f.status === 'warn'));
  for (const id of ['one', 'two']) fs.unlinkSync(path.join(root, 'dialstudio/works/default', id + '.json'));
  await cli('install-skill');
  write('.agents/skills/mallestudio/commands.md', 'stale');
  write('AGENTS.md', '<!-- mallestudio:begin -->\nold\n<!-- mallestudio:end -->');
  const stale = await doctor(false);
  assert.ok(stale.some(f => f.file.endsWith('commands.md') && f.status === 'error'));
  assert.ok(stale.some(f => f.file === 'AGENTS.md' && f.line === 2 && f.status === 'error'));
  await cli('install-skill', '--project');
  for (const [kind, plugin, config] of [['vite', 'dialkit', '{plugins: [plugin()]}'], ['next', 'withDialKit', 'plugin({})']]) {
    write('package.json', JSON.stringify({ dependencies: { [kind]: 'latest', mallestudio: 'latest' } }));
    const file = kind + '.config.ts';
    const line = "import { " + plugin + " as plugin } from 'mallestudio/" + kind + "';\n";
    write(file, line + 'export default {};');
    assert.ok((await doctor(false)).some(f => f.id === 'host' && f.status === 'error'));
    write(file, line + 'export default ' + config);
    await doctor(true);
    fs.unlinkSync(path.join(root, file));
  }
  fs.unlinkSync(path.join(root, 'package.json'));
  server = await startDevProxy({ root, serve: root, port: 0 });
  await doctor(false, '--url', server.origin + '/missing');
  const green = await doctor(true, '--url', server.workbench);
  assert.ok(green.every(f => f.status === 'pass'), JSON.stringify(green));
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  const hints = [], errors = [];
  page.on('console', m => { if (m.text().includes('Standalone page.')) hints.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(server.origin + '/');
  await page.locator('.dialkit-panel-toolbar').first().waitFor();
  assert.equal(await page.evaluate(() => DialKit.isInWorkbench()), false);
  await page.evaluate(() => { DialKit.createDialKit('Lens', { zoom: 2 }, { id: 'lens' }); });
  assert.equal(page.url(), server.origin + '/');
  assert.equal(hints.length, 1);
  assert.ok(hints[0].includes(server.workbench));
  await page.goto(server.workbench);
  const stage = page.frameLocator('iframe.dialstudio-stage');
  await stage.locator('main[data-hosted=true]').waitFor();
  await page.locator('.dialstudio-sidebar .dialkit-panel-toolbar').waitFor();
  assert.equal(await page.locator('.dialstudio-sidebar-panel').count(), 1);
  assert.equal(await stage.locator('#panel,.dialkit-root,.dialkit-panel-toolbar').count(), 0);
  const box = await page.locator('iframe.dialstudio-stage').boundingBox();
  const sidebar = await page.locator('.dialstudio-sidebar').boundingBox();
  assert.ok(box.width > 0 && box.height > 0 && box.x + box.width <= sidebar.x);
  assert.equal(await stage.locator('main').evaluate(() => DialKit.isInWorkbench()), true);
  assert.equal(await stage.locator('main').evaluate(() => {
    frameElement.removeAttribute('data-dialstudio-stage');
    frameElement.setAttribute('data-dialstudio-preview', '');
    return DialKit.isInWorkbench();
  }), true);
  assert.equal(hints.length, 1);
  for (const entry of ['index', 'vanilla/index']) assert.equal((await import('../dist/' + entry + '.js')).isInWorkbench(), false);
  for (const entry of ['index', 'vanilla']) for (const ext of ['js', 'cjs']) {
    const file = 'dist/production/' + entry + '.' + ext;
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /data-dialstudio-(stage|preview)|Standalone page\.|__dialstudio|startHttpSourceWriter/);
    assert.equal((await import('../' + file)).isInWorkbench(), false);
  }
  assert.equal(fs.statSync('dist/production/styles.css').size, 0);
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + site.address().port;
  assert.ok((await doctor(false, '--url', origin)).some(f => f.id === 'live' && f.message.includes('script')));
  await page.goto(origin);
  assert.equal(await page.evaluate(() => DialKit.createDialRoot().element.isConnected), false);
  assert.equal(await page.evaluate(() => DialKit.isInWorkbench()), false);
  assert.equal(await page.evaluate(async () => {
    const frame = document.createElement('iframe');
    frame.setAttribute('data-dialstudio-stage', '');
    frame.src = '/';
    const loaded = new Promise(resolve => { frame.onload = resolve; });
    document.body.append(frame);
    await loaded;
    return frame.contentWindow.DialKit.isInWorkbench();
  }), false, 'The deployed browser build stays inert even inside a marked frame');
  assert.deepEqual(errors, []);
  console.log('Optics green: Workbench and script HTTP 200, one sidebar, no duplicate Stage panel, standalone and production false.');
} finally {
  site.close();
  await browser?.close();
  await server?.close();
  fs.rmSync(scratch, { recursive: true, force: true });
}
