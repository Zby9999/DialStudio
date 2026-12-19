// Save and Copy prompt from the real workbench, with only a rule map dirty.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { createFsHost, saveRequest } from '../dist/host/index.js';
import { dialkit } from '../dist/vite/index.js';
import { dialstudio, until } from './lib/host-checks.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const scratch = path.join(root, '.test-projects');
fs.mkdirSync(scratch, { recursive: true });
const project = fs.mkdtempSync(path.join(scratch, 'save-rules-'));
const module = path.join(project, 'react.jsx');
const read = () => JSON.parse(fs.readFileSync(path.join(project, 'dialstudio/works/default/ink.json')));
const source = () => fs.readFileSync(module, 'utf8');
const cli = path.join(root, 'dist/writer/cli.js');
const run = (...args) => dialstudio(cli, project, ...args);
const browser = await chromium.launch({ channel: 'chrome' });
const errors = [];

async function exercise(save) {
  const server = await createServer({
    root: project, configFile: false, logLevel: 'error',
    server: { host: '127.0.0.1', port: 0 }, plugins: [dialkit({ save })],
    resolve: { alias: [{ find: /^mallestudio$/, replacement: path.join(root, 'dist/index.js') }] },
  });
  const page = await browser.newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
  page.setDefaultTimeout(8000);
  const prints = [];
  page.on('console', m => { if (m.text().startsWith('Print ')) prints.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  try {
    await server.listen();
    await page.goto(server.resolvedUrls.local[0] + '__dialstudio');
    const sidebar = page.locator('[data-dialstudio-sidebar]');
    const button = sidebar.locator('button[data-action="save"]');
    const copy = sidebar.locator('button[data-action="copy"]');
    const stage = page.frameLocator('iframe.dialstudio-stage');
    await copy.waitFor();
    await until(() => read().declared.controls.pattern.hasDerive, 'Seed with callback');
    if (save) assert.equal(await button.getAttribute('aria-disabled'), 'true');
    if (!save) {
      await until(() => !read().seedState.pending, 'settle the empty override');
      await copy.click();
      assert.match(await page.evaluate(() => navigator.clipboard.readText()), /Remove .*pattern.rules/);
      prints.length = 0;
      assert.match(run('save', 'ink'), /ink.pattern.rules/);
      await until(() => !read().seedRules && !read().declared.controls.pattern.rules, 'CLI removed rules');
      assert.match(source(), /derive: .*keep this callback/);
      await until(() => prints.includes('Print 7/62/0/32'), 'reloaded the saved declaration');
      assert.deepEqual([...new Set(prints)], ['Print 7/62/0/32']);
    }
    const before = source();
    run('variants', 'ink', 'set', 'size=73');
    await stage.getByText('7/73/0/32', { exact: true }).waitFor();
    await until(() => !read().seedState.pending, 'callback settled');
    assert.equal(source(), before);
    if (save) {
      assert.ok(await button.isEnabled(), 'a rule edit alone enables Save changes');
      prints.length = 0;
      await button.click();
      await until(async () => await button.getAttribute('data-state') === 'saved', 'saved feedback');
      assert.match(await button.getAttribute('title') ?? await button.getAttribute('data-dial-title'), /Saved 1 value/);
      await until(() => !read().seedRules && read().declared.controls.pattern.rules.size.oneOf[0] === 73, 'mirrored and cleaned');
      assert.equal(source(), before.replace('[30]', '[73]'));
      await until(async () => await button.getAttribute('aria-disabled') === 'true', 'Save is clean');
      assert.match(run('save', 'ink'), /nothing to save/);
      assert.deepEqual([...new Set(prints)], ['Print 7/73/0/32']);
    } else {
      assert.equal(await button.count(), 0);
      await copy.click();
      const prompt = await page.evaluate(() => navigator.clipboard.readText());
      assert.match(prompt, /pattern.*rules/s);
      assert.match(prompt, /"size":\s*\{\s*"oneOf":\s*\[\s*73/);
      assert.doesNotMatch(prompt, /"size": 73/);
      assert.match(prompt, /derive/);
      assert.equal(source(), before);
    }
  } finally {
    await page.close();
    await server.close();
  }
}

try {
  for (const name of ['react.html', 'react.jsx', 'paint.js']) {
    fs.copyFileSync(path.join(root, 'scripts/fixtures/seed', name), path.join(project, name));
  }
  fs.copyFileSync(path.join(project, 'react.html'), path.join(project, 'index.html'));
  const original = source().replace("type: 'seed', default: 7 }", `type: 'seed', default: 7,
      rules: { size: /* size range */ { oneOf: [30] } },
      derive: s => s === 9 ? { size: 99 } : {}, // keep this callback
    }`);
  fs.writeFileSync(module, original);
  await exercise(true);
  run('variants', 'ink', 'set', '--replace', '--rules', '{}');
  const pending = spawnSync(process.execPath, [cli, 'save', '--all'], { cwd: project, encoding: 'utf8' });
  assert.equal(pending.status, 1);
  assert.match(pending.stderr, /derive pending.*page/i);
  assert.equal(source(), original.replace('[30]', '[73]'));
  // A sidebar request can already be in flight when the CLI leaves a
  // callback pending. Neither its ordinary edit nor its rules may land.
  const { defaults, declared, seedRules } = read();
  const reply = await saveRequest({
    kind: 'panel', name: 'Ink', id: 'ink', defaults,
    edits: [
      { path: 'pattern', expected: 7, value: 8, control: { type: 'seed' } },
      { path: 'pattern.rules', expected: declared.controls.pattern.rules, value: seedRules, control: { type: 'seedRules' } },
    ],
  }, createFsHost(project), console);
  assert.match(reply.error, /derive pending.*page/i);
  assert.equal(source(), original.replace('[30]', '[73]'));
  await exercise(false);
  assert.deepEqual(errors, []);
  console.log('Rule-only Save, pending callback refusal and Copy prompt passed');
} finally {
  await browser.close();
  fs.rmSync(project, { recursive: true, force: true });
}
