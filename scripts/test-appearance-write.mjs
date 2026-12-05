// `npm run appearance:write` (#50): the 工作台外观 Subject's current values go into theme.css as the design
// variables' values, in every block that sets them (a light value is set twice: by data-theme and by the system
// setting), and nothing else in theme.css changes. Runs on copies; the real theme.css is only read.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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
  const result = spawnSync(process.execPath, [tsx, path.join(root, 'showcase/write-appearance.ts'), '--values', file, '--theme', theme], { encoding: 'utf8' });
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
    const values = JSON.parse(fs.readFileSync(committed, 'utf8')).values;
    assert.equal(Object.keys(values).length, 68, 'the file has a value for every control');
    assert.equal(write(values), original);
  });

  test('each value lands in the blocks for its theme, as CSS', () => {
    const css = write({ darkSurface: '#010203', lightSurface: '#123456', rowHeight: 30, lightQuietFill: 9, darkShadow: '0 1px 2px red', sidebarWidth: 320, lightSidebarBg: '#abcdef', stageBg: '#fefefe' });
    assert.match(block(css, '.dialkit-root'), /--dial-surface: #010203;/);
    assert.match(block(css, '.dialkit-root'), /--dial-row-height: 30px;/);
    assert.match(block(css, '.dialkit-root'), /--dial-shadow: 0 1px 2px red;/);
    for (const selector of ['.dialkit-root[data-theme="light"]', '.dialkit-root[data-theme="system"]']) {
      assert.match(block(css, selector), /--dial-surface: #123456;/, selector);
      assert.match(block(css, selector), /--dial-quiet-fill: 9%;/, selector);
    }
    assert.match(block(css, '.dialstudio-host'), /--dialstudio-sidebar-width: 320px;/);
    assert.match(block(css, '.dialstudio-host'), /--dialstudio-stage-bg: #fefefe;/);
    assert.match(block(css, '.dialstudio-host'), /--dialstudio-sidebar-bg: #161616;/, 'the dark sidebar keeps its value');
    for (const selector of ['.dialstudio-host[data-theme="light"]', '.dialstudio-host:not([data-theme="dark"])']) {
      assert.match(block(css, selector), /--dialstudio-sidebar-bg: #abcdef;/, selector);
    }
    const changed = css.split('\n').filter((line, i) => line !== original.split('\n')[i]);
    assert.equal(css.split('\n').length, original.split('\n').length, 'no line added or removed');
    assert.equal(changed.length, 11, `only the lines of those variables change: ${changed.join(' | ')}`);
  });

  test('a value of the wrong type is left out', () => {
    assert.equal(write({ rowHeight: '30px', darkSurface: 5 }), original);
  });
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

console.log(`\n${passed} passed`);
