// Run after npm run build. `dialstudio migrate` on what migrating three real projects from scratch still left to do
// by hand (issue #100; scripts/fixtures/migrate-gaps, synthetic): English keys written beside each label in a spec the
// config is built from at run time, an action keyed by a playback name the page would refuse, DialRoot's `theme` and
// `versions` (gone in Dialstudio), a DialKit page that is a link to a file outside the project, one call declaring a
// panel per run-time id, and code or stylesheets that reach into the panel by its classes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-migrate-gaps-')));
let project;
const fresh = () => {
  project = path.join(scratch, `project-${Math.random().toString(36).slice(2)}`);
  fs.cpSync(path.join(root, 'scripts/fixtures/migrate-gaps'), project, { recursive: true });
};
const read = (file) => fs.readFileSync(path.join(project, file), 'utf8');
const planFile = 'dialstudio/migrate-plan.json';
const plan = () => JSON.parse(read(planFile));
const setKeys = (id, keys) => {
  const data = plan();
  for (const [from, key] of Object.entries(keys)) data.panels[id].controls[from].key = key;
  fs.writeFileSync(path.join(project, planFile), JSON.stringify(data, null, 2));
};

function run(args) {
  const result = spawnSync(process.execPath, [cli, 'migrate', ...args], { cwd: project, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

let passed = 0;
function test(name, body) {
  fresh();
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('keys come from the spec a run-time config is built from, where each label is written beside its English key', () => {
    const result = run(['dialkit-export.json']);
    const controls = plan().panels.scene.controls;
    assert.equal(controls['灯光.亮度'].key, 'lightPower');
    assert.equal(controls['灯光.颜色'].key, 'lightTint');
    assert.equal(controls['镜头.视角（度）'].key, 'cameraFov');
    assert.equal(controls['灯光.模式'].key, 'lightMode'); // `['模式', { type: 'select', … }]` is a control, not a folder
    assert.ok(!/scene .*needs an English key/.test(result.err), result.err);
  });

  test('a button keyed or labelled with a playback name, which the page would refuse, needs a decision', () => {
    run(['dialkit-export.json']);
    setKeys('intro', { 速度: 'speed', 重新入场: 'replay' });
    setKeys('state-a', { 透明度: 'opacity' });
    setKeys('state-b', { 透明度: 'opacity' });
    const result = run(['dialkit-export.json']);
    assert.equal(result.code, 1);
    assert.ok(result.err.includes(
      `intro 重新入场: the key "replay" names playback, which Dialstudio refuses for a button in the sidebar: make the entry { "replay": true } so the title bar's replay calls it, or give it another key`,
    ), result.err);
    setKeys('intro', { 重新入场: 'restart' });
    assert.ok(!run(['dialkit-export.json']).err.includes('intro 重新入场'));
  });

  test("--write drops DialRoot's theme and versions, which Dialstudio does not have (it is dark only)", () => {
    run(['dialkit-export.json']);
    setKeys('intro', { 速度: 'speed', 重新入场: 'restart' });
    setKeys('state-a', { 透明度: 'opacity' });
    setKeys('state-b', { 透明度: 'opacity' });
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    assert.ok(read('src/Scene.tsx').includes('<DialRoot position="top-right" />'), read('src/Scene.tsx'));
    assert.ok(read('src/bench.js').includes("createDialRoot({ position: 'top-right' });"), read('src/bench.js'));
  });

  test('a DialKit page that is a link to a file outside the project is reported, and neither read nor changed', () => {
    const outside = path.join(scratch, `outside-${Math.random().toString(36).slice(2)}`);
    fs.mkdirSync(outside);
    const page = `<script src="./vendor/dialkit/browser.global.js"></script>\n<script>DialKit.createDialKit('台', { 亮: 1 }, { id: 'bench' });</script>\n`;
    fs.writeFileSync(path.join(outside, 'bench.html'), page);
    fs.writeFileSync(path.join(outside, 'notes.html'), '<p>nothing about panels</p>\n');
    fs.mkdirSync(path.join(project, 'public'));
    fs.symlinkSync(path.join(outside, 'bench.html'), path.join(project, 'public/bench.html'));
    fs.symlinkSync(path.join(outside, 'notes.html'), path.join(project, 'public/notes.html'));
    // The panel the linked page declares was exported too: it is left to its own project, with nothing to decide here.
    const bench = { id: 'bench', name: '台', kind: 'panel', controls: [{ type: 'slider', path: '亮', label: '亮', min: 0, max: 1, step: 0.1 }], values: { 亮: 1 }, defaults: { 亮: 1 } };
    fs.writeFileSync(path.join(project, 'bench-export.json'), JSON.stringify({ format: 'dialkit-export', version: 1, url: 'http://localhost:5173/bench.html', exportedAt: '2026-12-06T00:00:00.000Z', storage: {}, panels: [bench] }));
    fs.writeFileSync(path.join(project, 'src/bench-values.ts'), "export const kept = localStorage.getItem('dialkit:bench');\n");
    run(['dialkit-export.json', 'bench-export.json']);
    setKeys('intro', { 速度: 'speed', 重新入场: 'restart' });
    setKeys('state-a', { 透明度: 'opacity' });
    setKeys('state-b', { 透明度: 'opacity' });
    const result = run(['dialkit-export.json', 'bench-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    assert.ok(result.out.includes(
      `bench: declared in public/bench.html, a link to ${path.join(outside, 'bench.html')}, outside the project, so it is not migrated here: migrate it in the project it belongs to`,
    ), result.out);
    assert.ok(!plan().panels.bench, 'no plan for a panel of another project');
    assert.ok(result.out.includes(
      `src/bench-values.ts:1: reads "dialkit:bench", where DialKit kept bench's values in the browser; bench is declared in public/bench.html, outside the project, and is not migrated here: leave this until that project is migrated, then read the Subject file it writes`,
    ), result.out);
    assert.ok(!/no useDialKit or createDialKit call with this id/.test(result.out), result.out);
    assert.ok(!fs.existsSync(path.join(project, 'dialstudio/works/default/bench.json')));
    assert.ok(result.out.includes(
      `public/bench.html: a link to ${path.join(outside, 'bench.html')}, outside the project, so it was not read or changed; it uses DialKit: migrate it in the project it belongs to`,
    ), result.out);
    assert.ok(!result.out.includes('public/notes.html'), result.out);
    assert.equal(fs.readFileSync(path.join(outside, 'bench.html'), 'utf8'), page);
  });

  test('one call that declares a panel per id built at run time is matched to the panels exported from it', () => {
    run(['dialkit-export.json']);
    setKeys('intro', { 速度: 'speed', 重新入场: 'restart' });
    setKeys('state-a', { 透明度: 'opacity' });
    setKeys('state-b', { 透明度: 'opacity' });
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    assert.ok(result.out.includes(
      'src/States.tsx:5: one call declares state-a, state-b (its id is built at run time: `state-${…}`), so it is not changed: make its id each panel\'s Subject key (state-a → stateA, state-b → stateB) and its config flat with the keys in the plan',
    ), result.out);
    assert.ok(result.out.includes(
      'src/States.tsx:6: reads "dialkit:state-…", where DialKit kept the values of state-a, state-b in the browser; Dialstudio keeps them in dialstudio/works/default/stateA.json, dialstudio/works/default/stateB.json, by new keys (透明度 → opacity): read the file of each panel\'s Subject in its place',
    ), result.out);
    assert.ok(!/state-\w*: no useDialKit|not on the exported page|no panel state- was exported/.test(result.out), result.out);
    // a key that ends where the id goes is the family's too
    assert.ok(result.out.includes('src/States.tsx:9: reads "dialkit:state-…", where DialKit kept the values of state-a, state-b in the browser'), result.out);
    // a literal key is that one panel's, not the family's: state-c was not exported
    assert.ok(result.out.includes('src/States.tsx:7: reads "dialkit:state-c", where DialKit kept state-c\'s values in the browser; no panel state-c was exported'), result.out);
  });

  test("code and stylesheets that reach into DialKit's panel are told the panel is now in the workbench's sidebar", () => {
    run(['dialkit-export.json']);
    setKeys('intro', { 速度: 'speed', 重新入场: 'restart' });
    setKeys('state-a', { 透明度: 'opacity' });
    setKeys('state-b', { 透明度: 'opacity' });
    const result = run(['dialkit-export.json']);
    assert.equal(result.code, 0, result.err);
    const outside = "in the workbench the controls are drawn in its sidebar, outside this page's document, so";
    assert.ok(result.out.includes(
      `src/picking.ts:3: reaches into DialKit's panel (.dialkit-color-popover): ${outside} this finds nothing there (the page opened on its own still has its panel); remove it, or keep it only for the page on its own`,
    ), result.out);
    assert.ok(!result.out.includes('reaches into DialKit\'s panel (.dialkit-export'), result.out); // a file name, not a selector
    assert.ok(!/panel\.css:1:/.test(result.out), result.out); // a comment, not a rule
    assert.ok(result.out.includes(
      `src/styles/panel.css:2: styles DialKit's panel (.dialkit-root, .dialkit-slider-label): ${outside} these rules do not reach it there; remove them, or keep them only for the page on its own`,
    ), result.out);
  });

  console.log(`✓ ${passed} migrate gap tests`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
