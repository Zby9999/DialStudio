// `npm run appearance:save` (#50): the Appearance Subject's current values go into theme.css as the design
// variables' values, in every block that sets them (a light value is set twice: by data-theme and by the system
// setting), and nothing else in theme.css changes. Runs on copies; the real theme.css is only read.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { committedSubject } from './lib/committed-subject.mjs';

const root = path.resolve(import.meta.dirname, '..');
const tsx = path.join(root, 'node_modules/tsx/dist/cli.mjs');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-appearance-'));
const theme = path.join(scratch, 'theme.css');
const original = fs.readFileSync(path.join(root, 'src/styles/theme.css'), 'utf8');
const committed = path.join(root, 'showcase/dialstudio/works/default/appearance.json');

function write(values) {
  fs.writeFileSync(theme, original);
  const file = path.join(scratch, 'appearance.json');
  fs.writeFileSync(file, JSON.stringify({ values }));
  const result = spawnSync(process.execPath, [tsx, path.join(root, 'showcase/save-appearance.ts'), '--values', file, '--theme', theme], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return fs.readFileSync(theme, 'utf8');
}

/** The body of the first rule whose selector is exactly `selector`. */
function block(css, selector) {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `theme.css has ${selector}`);
  return css.slice(start, css.indexOf('}', start));
}

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('the committed values are theme.css as it is: writing them changes nothing', () => {
    const values = committedSubject(committed, root).values; // as committed, not as tuned since (#93)
    assert.equal(Object.keys(values).length, 69, 'the file has a value for every control');
    assert.equal(write(values), original);
  });

  test('each value lands in the blocks for its theme, as CSS', () => {
    const css = write({ slate800: '#010203', rowHeight: 30, darkShadow: '0 1px 2px red', lightQuietFill: 9, fontWeightTitle: 700, fontNumeric: false, fontUi: 'system', sidebarWidth: 340, stageBg: '#fefefe', lightSidebarBorder: '#abcdef' });
    assert.match(block(css, '.dialstudio-workbench'), /--dial-slate-800: #010203;/, 'the palette, shared by .dialkit-root and the host page');
    assert.match(block(css, '.dialkit-root'), /--dial-surface: var\(--dial-slate-800\);/, 'roles keep pointing at the palette');
    assert.match(block(css, '.dialkit-root'), /--dial-row-height: 30px;/);
    assert.match(block(css, '.dialkit-root'), /--dial-shadow: 0 1px 2px red;/);
    assert.match(block(css, '.dialkit-root'), /--dial-font-weight-title: 700;/);
    assert.match(block(css, '.dialkit-root'), /--dial-font-numeric: normal;/, 'the tabular-figures switch off');
    assert.match(block(css, '.dialkit-root'), /--dial-font-ui: system-ui, -apple-system, 'SF Pro Display', sans-serif;/, 'the System font choice');
    for (const selector of ['.dialkit-root[data-theme="light"]', '.dialkit-root[data-theme="system"]']) {
      assert.match(block(css, selector), /--dial-quiet-fill: 9%;/, selector);
    }
    assert.match(block(css, '.dialstudio-host'), /--dialstudio-sidebar-width: 340px;/);
    assert.match(block(css, '.dialstudio-host'), /--dialstudio-stage-bg: #fefefe;/);
    assert.match(block(css, '.dialstudio-host'), /--dialstudio-sidebar-border: #242932;/, 'the dark border keeps its value');
    for (const selector of ['.dialstudio-host[data-theme="light"]', '.dialstudio-host:not([data-theme="dark"])']) {
      assert.match(block(css, selector), /--dialstudio-sidebar-border: #abcdef;/, selector);
    }
    const changed = css.split('\n').filter((line, i) => line !== original.split('\n')[i]);
    assert.equal(css.split('\n').length, original.split('\n').length, 'no line added or removed');
    assert.equal(changed.length, 12, `only the lines of those variables change: ${changed.join(' | ')}`);
  });

  test('a value of the wrong type is left out', () => {
    assert.equal(write({ rowHeight: '30px', slate50: 5 }), original);
  });
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

console.log(`\n${passed} passed`);
