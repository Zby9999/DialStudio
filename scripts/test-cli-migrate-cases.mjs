// Run after npm run build. `dialstudio migrate` (issue #99) on the four kinds of code it once left to be found by hand
// (scripts/fixtures/migrate-cases, synthetic): a config built at run time, values not read by name (handed on whole,
// under another name, taken apart), a DialKit build kept in the project and loaded by a script tag, and code that
// reads DialKit's `dialkit:` localStorage. Each is reported with its file, line and fix; --write fixes what it can.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-migrate-cases-')));
let project;
const fresh = () => {
  project = path.join(scratch, `project-${Math.random().toString(36).slice(2)}`);
  fs.cpSync(path.join(root, 'scripts/fixtures/migrate-cases'), project, { recursive: true });
};
const read = (file) => fs.readFileSync(path.join(project, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(project, file));
const planFile = 'dialstudio/migrate-plan.json';

function run(args) {
  const result = spawnSync(process.execPath, [cli, 'migrate', ...args], { cwd: project, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

/** Plan, then give every control the English key a person would. */
const KEYS = {
  lens: { '外形.圆角': 'radius', 透明: 'clear' },
  pen: { '笔触.粗细': 'width', '笔触.颜色': 'color', 虚线: 'dashed' },
  grid: { '间距.横向': 'gapX', '间距.纵向': 'gapY' },
  desk: { '光.亮度': 'brightness', '光.颜色': 'color' },
};
function planned() {
  run(['dialkit-export.json']);
  const data = JSON.parse(read(planFile));
  for (const [id, keys] of Object.entries(KEYS)) for (const [from, key] of Object.entries(keys)) data.panels[id].controls[from].key = key;
  fs.writeFileSync(path.join(project, planFile), JSON.stringify(data, null, 2));
}

let passed = 0;
function test(name, body) {
  fresh();
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('code reading dialkit: localStorage is reported with where the values are now and how to read them', () => {
    planned();
    const result = run(['dialkit-export.json']);
    assert.equal(result.code, 0, result.err);
    assert.ok(result.out.includes(
      `src/follow-lens.ts:2: reads "dialkit:lens", where DialKit kept lens's values in the browser; Dialstudio keeps them in dialstudio/works/default/lens.json, by new keys (外形.圆角 → radius, 透明 → clear): import it (import lens from '../dialstudio/works/default/lens.json') and read lens.values, or read useDialKit(…, { id: 'lens' }) on a page that declares it`,
    ), result.out);
  });

  test('a config built at run time is reported with the function that builds it and the flat config to build, and left as it was', () => {
    planned();
    const grid = read('src/Grid.tsx');
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    assert.ok(result.out.includes(
      `src/Grid.tsx:6: grid's config is built at run time by gridConfig (src/grid-spec.ts:3), so it is not changed: make it build a flat config with English keys (间距.横向 → gapX, 间距.纵向 → gapY), as in useDialKit('Grid', { gapX: [8, 0, 32, 1], gapY: [4, 0, 32, 1] }, { id: 'grid' }), with no persist; then read v.间距.横向 as v.gapX`,
    ), result.out);
    assert.equal(read('src/Grid.tsx'), grid.replace("from 'dialkit'", "from 'dialstudio'"), 'only the import changes');
  });

  test('--write: values read under another name or taken apart are followed, and every read uses the new keys', () => {
    planned();
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    const code = read('src/Pen.tsx');
    assert.ok(code.includes("const pen = useDialKit('Pen', { width: [2, 1, 8, 1], color: '#ff0000', dashed: false }, { id: 'pen' });"), code);
    assert.ok(code.includes("strokeWidth={pen.width} stroke={pen.color} strokeDasharray={pen.dashed ? '4 2' : undefined}"), code);
    assert.ok(!/\bdials\b/.test(code) && !code.includes('const {'), `the alias and the destructuring are gone: ${code}`);
    assert.ok(!/src\/Pen\.tsx:\d/.test(result.out), `nothing left to do for pen: ${result.out}`);
  });

  test('--write: values handed on whole keep the shape they had, through a function the report names', () => {
    planned();
    const glass = read('src/Glass.tsx');
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    const code = read('src/Lens.tsx');
    assert.ok(code.includes("const v = lensShape(useDialKit('Lens', { radius: [12, 0, 40, 1], clear: true }, { id: 'lens' }));"), code);
    assert.ok(code.includes('function lensShape<V extends Record<\'radius\' | \'clear\', unknown>>(v: V) {'), code);
    assert.ok(code.includes('const shape = { 外形: { 圆角: v.radius }, 透明: v.clear };'), code);
    assert.ok(code.indexOf('lensShapes = new WeakMap') > code.indexOf("from './Glass'"), `the function goes after the imports: ${code}`);
    assert.equal(read('src/Glass.tsx'), glass, 'the code that takes them is unchanged');
    assert.ok(result.out.includes(
      "src/Lens.tsx:6: lens's values are handed on whole (line 7: dials={v}), so lensShape(…) gives them the shape they had: the code that takes them reads them as before. To read the new keys there (外形.圆角 → radius, 透明 → clear), change it and drop lensShape",
    ), result.out);
  });

  test('--write: a page loading a DialKit build kept in the project loads Dialstudio\'s in its place, its panel migrated', () => {
    planned();
    const dry = run(['dialkit-export.json']);
    assert.ok(dry.out.includes('changes bench/index.html') && dry.out.includes('changes bench/vendor/dialstudio/browser.global.js'), dry.out);
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    const html = read('bench/index.html');
    assert.ok(html.includes('<link rel="stylesheet" href="./vendor/dialstudio/styles.css" />'), html);
    assert.ok(html.includes('<script src="./vendor/dialstudio/browser.global.js"></script>'), html);
    assert.ok(html.includes("const kit = DialKit.createDialKit('Desk', { brightness: [1, 0, 2, 0.1], color: '#ffd8a8' }, { id: 'desk' });"), html);
    assert.ok(html.includes('lamp.style.opacity = String(kit.values.brightness / 2);') && html.includes('lamp.style.background = kit.values.color;'), html);
    assert.equal(read('bench/vendor/dialstudio/browser.global.js'), fs.readFileSync(path.join(root, 'dist/vanilla/browser.global.js'), 'utf8'));
    assert.equal(read('bench/vendor/dialstudio/styles.css'), fs.readFileSync(path.join(root, 'dist/vanilla/styles.css'), 'utf8'));
    assert.ok(result.out.includes('bench/vendor/dialkit: a copy of DialKit kept in the project, which no page loads now: delete it'), result.out);
  });

  test('a page whose panel is left to do by hand keeps its DialKit build, and the report says how to swap it', () => {
    fresh();
    const page = read('bench/index.html').replace("{ 光: { 亮度: [1, 0, 2, 0.1], 颜色: '#ffd8a8' } }", 'window.DESK_CONFIG');
    fs.writeFileSync(path.join(project, 'bench/index.html'), page);
    planned();
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    assert.equal(read('bench/index.html'), page, 'the page is left as it was');
    assert.equal(exists('bench/vendor/dialstudio'), false);
    assert.ok(result.out.includes(
      'bench/index.html:10: loads the DialKit build kept in bench/vendor/dialkit; it stays while desk (line 13) is left to do by hand. Then copy browser.global.js and styles.css from node_modules/dialstudio/dist/vanilla to bench/vendor/dialstudio, and load them here and at line 6 in its place',
    ), result.out);
  });

  test('edge cases: a taken name, a write to storage, a page under public/, a panel imported by a page, the installed build, code in a dialkit folder', () => {
    const write = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
      fs.writeFileSync(path.join(project, file), text);
    };
    const stub = read('bench/vendor/dialkit/browser.global.js');
    write('src/Lens.tsx', read('src/Lens.tsx').replace('/** The values', "const lensShape = 'round';\n\n/** The values"));
    write('src/save-pen.ts', "export const savePen = (values: unknown) => localStorage.setItem('dialkit:pen', JSON.stringify({ values }));\n");
    // Served from public/ by Vite under /vendor/…; declares no panel, so it is swapped.
    write('public/vendor/dialkit/browser.global.js', stub);
    write('splash.html', '<script src="/vendor/dialkit/browser.global.js"></script>\n<p>splash</p>\n');
    // A panel in a module the page's script imports, not on the exported page: the build stays.
    write('kiosk/vendor/dialkit/browser.global.js', stub);
    write('kiosk/index.html', '<script src="./vendor/dialkit/browser.global.js"></script>\n<script type="module" src="./app.js"></script>\n');
    write('kiosk/app.js', "import './panel.js';\n");
    write('kiosk/panel.js', "DialKit.createDialKit('亭', { 亮度: [1, 0, 2, 0.1] }, { id: 'kiosk' });\n");
    // DialKit's installed build, loaded straight from node_modules: reported, never written into.
    write('node_modules/dialkit/dist/browser.global.js', stub);
    write('installed.html', '<script src="./node_modules/dialkit/dist/browser.global.js"></script>\n');
    // The project's own module in a folder named dialkit is code, not a copy of DialKit.
    write('src/dialkit/panels.ts', "import { useDialKit } from 'dialkit';\nexport const usePanels = () => useDialKit('面板', { 大小: [1, 0, 2, 1] }, { id: 'panels' });\n");
    planned();
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    const lens = read('src/Lens.tsx');
    assert.ok(lens.includes('const v = lensShape2(useDialKit(') && lens.includes("const lensShape = 'round';"), lens);
    assert.ok(result.out.includes("src/save-pen.ts:1: writes \"dialkit:pen\", where DialKit kept pen's values in the browser; Dialstudio keeps them in dialstudio/works/default/pen.json, by new keys (笔触.粗细 → width, 笔触.颜色 → color, 虚线 → dashed), and does not read this: set values with npx dialstudio set pen.width <value> (for 笔触.粗细), or with setValue on a page that declares it"), result.out);
    assert.equal(read('splash.html'), '<script src="/vendor/dialstudio/browser.global.js"></script>\n<p>splash</p>\n');
    assert.ok(exists('public/vendor/dialstudio/browser.global.js') && !exists('vendor'), 'the build goes beside the copy, in public/');
    assert.ok(result.out.includes('public/vendor/dialkit: a copy of DialKit kept in the project, which no page loads now: delete it'), result.out);
    assert.ok(result.out.includes('kiosk/index.html:1: loads the DialKit build kept in kiosk/vendor/dialkit; it stays while kiosk (kiosk/panel.js:1) is left to do by hand.'), result.out);
    assert.equal(exists('kiosk/vendor/dialstudio'), false);
    assert.ok(result.out.includes("installed.html:1: loads ./node_modules/dialkit/dist/browser.global.js, DialKit's installed build: once dialstudio is installed, load node_modules/dialstudio/dist/vanilla/browser.global.js in its place"), result.out);
    assert.equal(exists('node_modules/dialstudio'), false, 'nothing is written into node_modules');
    assert.ok(result.out.includes('src/dialkit/panels.ts:2: panels was not on the exported page'), result.out);
    assert.ok(!result.out.includes('src/dialkit: a copy'), result.out);
  });
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
console.log(`${passed} migrate case tests passed`);
