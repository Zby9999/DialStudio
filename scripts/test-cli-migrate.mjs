// Run after npm run build. `mallestudio migrate` (issue #32) on a copy of a small DialKit project
// (scripts/fixtures/migrate): a panel with Chinese keys and folders in a literal config, a playback button, and a
// panel built at run time from a spec, exported with the script `mallestudio migrate --export-script` prints.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-migrate-')));
let project;
const fresh = () => {
  project = path.join(scratch, `project-${Math.random().toString(36).slice(2)}`);
  fs.cpSync(path.join(root, 'scripts/fixtures/migrate'), project, { recursive: true });
};
const read = (file) => fs.readFileSync(path.join(project, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(project, file));
const subject = (key) => JSON.parse(read(`dialstudio/works/default/${key}.json`));
const planFile = 'dialstudio/migrate-plan.json';
const plan = () => JSON.parse(read(planFile));
const writePlan = (data) => fs.writeFileSync(path.join(project, planFile), JSON.stringify(data, null, 2));

function run(args) {
  const result = spawnSync(process.execPath, [cli, 'migrate', ...args], { cwd: project, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

/**
 * Give every control the plan leaves without an English key one (scene's from its label's number), and decide where
 * scene's undecided controls go: 光 in two Sections, the last two folders in a Subject of their own.
 */
function fillKeys() {
  const data = plan();
  data.panels['card-zh'].controls['显示'].key = 'visible';
  data.panels.scene.subjects.scene2 = 'Scene 2';
  for (const [from, entry] of Object.entries(data.panels.scene.controls)) {
    const folder = from.split('.')[0];
    const n = Number(from.split('强度')[1]);
    if (!entry.key) entry.key = `${['light', 'fog', 'ground', 'sky', 'dust', 'lens', 'tone', 'grain', 'frame'][['光', '雾', '地面', '天空', '粒子', '镜头', '色调', '噪点 RGB', '边框'].indexOf(folder)]}${n}`;
    entry.subject = folder === '噪点 RGB' || folder === '边框' ? 'scene2' : 'scene';
    entry.section = folder === '光' && n > 12 ? '光 2' : folder;
  }
  writePlan(data);
}

let passed = 0;
function test(name, body) {
  fresh();
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('first run: writes a plan with what it could work out and stops on what needs deciding, writing nothing else', () => {
    const source = read('src/Card.tsx');
    const result = run(['dialkit-export.json']);
    assert.equal(result.code, 1, result.out + result.err);
    const data = plan();
    const card = data.panels['card-zh'];
    assert.deepEqual(card.subjects, { card: 'Card' }, 'the Subject key from the id, an English label from the key');
    // English keys read off the code: each value is written to an English property or a CSS name.
    assert.deepEqual(card.controls['外形.圆角'], { subject: 'card', key: 'radius', section: '外形', label: '圆角' });
    assert.deepEqual(card.controls['外形.阴影（模糊半径，像素）'], { subject: 'card', key: 'shadow', section: '外形', label: '阴影', hint: '阴影（模糊半径，像素）' }, 'the explanation goes to the hint');
    assert.equal(card.controls['颜色.描边'].key, 'borderColor');
    assert.deepEqual(card.controls['显示'], { subject: 'card', key: '', section: null, label: '显示' }, 'no English key to read: left to decide');
    assert.deepEqual(card.controls['预览.replay'], { replay: true }, 'the replay button becomes the title bar replay');
    assert.ok(result.err.includes('card-zh 显示: needs an English key'), result.err);
    assert.ok(result.err.includes('scene 光.强度1: needs an English key'), result.err);
    assert.ok(result.out.includes(planFile), result.out);
    assert.equal(exists('dialstudio/works'), false, 'no Subject file yet');
    assert.equal(read('src/Card.tsx'), source, 'source untouched');
  });

  test('capacity: a panel over capacity with nothing to tell its controls apart is left undecided, not cut in order', () => {
    const result = run(['dialkit-export.json']);
    assert.equal(result.code, 1);
    const scene = plan().panels.scene;
    assert.deepEqual(scene.subjects, { scene: 'Scene' }, 'the panel keeps its Subject, to put controls in');
    assert.deepEqual(scene.controls['光.强度13'], { subject: '?', key: '', section: '?', label: '强度13' }, 'a Section over 12 with nothing to split it by: its Section is undecided');
    assert.equal(scene.controls['噪点 RGB.强度1'].section, '噪点 RGB', 'a Section is labelled with the folder key as written, not as DialKit spaced its capitals');
    assert.ok(Object.values(scene.controls).every((c) => c.subject === '?'), 'nine Sections nothing groups: their Subject is undecided');
    assert.ok(result.out.includes('scene 光: 14 controls, more than the 12 a Section holds, and nothing in their labels, keys or code tells them apart'), result.out);
    assert.ok(result.out.includes('scene: 9 Sections, more than the 8 a Subject holds, and nothing in their names, keys or code tells which go together'), result.out);
    assert.ok(result.err.includes('scene: undecided ("?"): which Subject (scene, or a new one) these 30 go in; set "subject" (and "section" where it is "?") for each in the plan: 光.强度1, 光.强度2'), result.err);
  });

  test('with the keys decided: says it is ready, and writes nothing without --write', () => {
    run(['dialkit-export.json']);
    fillKeys();
    const result = run(['dialkit-export.json']);
    assert.equal(result.code, 0, result.err);
    assert.ok(result.out.includes('Run again with --write'), result.out);
    assert.ok(result.out.includes('changes src/Card.tsx'), 'the files it would change: ' + result.out);
    assert.ok(/then left to do by hand:\n[^]*src\/Scene\.tsx:\d+: scene is split into scene, scene2/.test(result.out), 'what --write would leave to do by hand, before anything is written: ' + result.out);
    assert.ok(result.out.includes('src/Lamp.tsx:9: the option label "暖色调的柔和光线带一点琥珀色" of lamp light.mode is wider than the 12 an option label may be; shorten it in the code'), result.out);
    assert.equal(exists('dialstudio/works'), false);
  });

  test('--write: each Subject gets a file with its values (as the browser kept them), defaults, Sections, labels and hints', () => {
    run(['dialkit-export.json']);
    fillKeys();
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.err);
    const card = subject('card');
    assert.deepEqual(card.values, { radius: 20, shadow: 8, visible: true, fill: '#223344', borderColor: '#ffffff' }, 'the tuned radius came from localStorage');
    assert.deepEqual(card.defaults, { radius: 12, shadow: 8, visible: true, fill: '#223344', borderColor: '#ffffff' });
    assert.deepEqual(card.structure.sections, [{ label: '外形', controls: ['radius', 'shadow'] }, { label: '颜色', controls: ['fill', 'borderColor'] }]);
    assert.deepEqual(card.structure.controls.shadow, { label: '阴影', hint: '阴影（模糊半径，像素）' });
    assert.deepEqual(card.declared, {
      label: 'Card',
      controls: { radius: { type: 'slider', min: 0, max: 40, step: 1 }, shadow: { type: 'slider', min: 0, max: 32, step: 1 }, visible: { type: 'toggle' }, fill: { type: 'color' }, borderColor: { type: 'color' } },
    });
    assert.equal(Object.keys(subject('scene').values).length, 14 + 6 * 2, "scene keeps its first 8 Sections: 光 and 光 2, and six more");
    assert.deepEqual(subject('scene2').structure.sections.map((s) => s.label), ['噪点 RGB', '边框']);
    assert.ok(result.out.includes('card "Card": 5 controls in 2 Sections'), result.out);
  });

  test('--write: a literal config becomes flat with English keys, its reads follow, and the replay button moves to the title bar', () => {
    run(['dialkit-export.json']);
    fillKeys();
    run(['dialkit-export.json', '--write']);
    const code = read('src/Card.tsx');
    assert.ok(code.includes("import { DialRoot, useDialKit, usePlaybarReplay } from 'mallestudio';"), code);
    assert.ok(code.includes("import 'mallestudio/styles.css';"), code);
    assert.ok(code.includes(`    'Card',
    {
      radius: [12, 0, 40, 1],
      shadow: [8, 0, 32, 1],
      visible: true,
      fill: { type: 'color', default: '#223344' },
      borderColor: '#ffffff',
    },`), code);
    assert.ok(/id: 'card',\n    \},\n  \);/.test(code), `id is the Subject key, persist and onAction are gone: ${code}`);
    assert.ok(code.includes('const onCardAction = (action: string) => {'), code);
    assert.ok(code.includes("usePlaybarReplay(() => onCardAction('预览.replay'));"), code);
    assert.ok(!code.includes('const shape') && !code.includes('colors') && !/const\s*;/.test(code), `the folder aliases are gone, with their declaration: ${code}`);
    assert.ok(code.includes('Object.assign(cardFeel, { radius: v.radius, shadow: v.shadow, fill: v.fill });'), code);
    assert.ok(code.includes('opacity: v.visible ? 1 : 0, borderColor: v.borderColor'), code);
    assert.ok(!/dialkit/.test(code), 'no dialkit left');
    assert.ok(read('src/Chip.tsx').includes('useDialKit("Chip", { gap: [4, 0, 16, 1] }, { id: "chip" });'), read('src/Chip.tsx'));
  });

  test('--write: what it cannot do is reported, and the code it cannot read is left as it was', () => {
    run(['dialkit-export.json']);
    fillKeys();
    const scene = read('src/Scene.tsx');
    const out = run(['dialkit-export.json', '--write']).out;
    assert.ok(out.includes('left to do by hand:'), out);
    assert.ok(out.includes('src/Scene.tsx:8: scene is split into scene, scene2'), out);
    assert.ok(out.includes('old-panel: this browser kept values for it, but its panel was not on the exported page'), out);
    assert.ok(out.includes('src/Badge.tsx:5: badge was not on the exported page, so it is not migrated: export from a page that shows it, and run again'), out);
    assert.ok(out.includes('src/follow-card.ts:3: reads "dialkit:card-zh"'), out);
    assert.ok(!out.includes('card-feel.ts'), `a comment that says DialKit is not reported: ${out}`);
    assert.ok(!out.includes('re-opens'), `prose that says dialkit is not reported: ${out}`);
    assert.ok(out.includes('card "Card": 5 controls in 2 Sections') && out.includes('lamp "Lamp": 2 controls in 1 Section'), out);
    assert.ok(out.includes('package.json: replace the dialkit dependency (dependencies) with mallestudio'), out);
    assert.equal(read('src/Scene.tsx'), scene.replace('from "dialkit"', 'from "mallestudio"'), 'only the import changes');
  });

  test('--write: a config also read elsewhere is reported and left as it was', () => {
    run(['dialkit-export.json']);
    fillKeys();
    const lamp = read('src/Lamp.tsx');
    const out = run(['dialkit-export.json', '--write']).out;
    assert.ok(out.includes("src/Lamp.tsx:9: lamp's config LAMP_DIALS is read elsewhere too (line 14), so it is not changed"), out);
    assert.equal(read('src/Lamp.tsx'), lamp.replace('from "dialkit"', 'from "mallestudio"'));
    assert.deepEqual(subject('lamp').values, { power: 1, mode: 'warm' }, 'its Subject file is written all the same');
  });

  test('a button kept in the sidebar is held to the button label limit', () => {
    run(['dialkit-export.json']);
    fillKeys();
    const data = plan();
    data.panels['card-zh'].controls['预览.replay'] = { subject: 'card', key: 'replay', section: null, label: '重新播放这一整段从头开始的入场动画和退场的动画' };
    writePlan(data);
    const result = run(['dialkit-export.json']);
    assert.equal(result.code, 1, result.out);
    assert.ok(result.err.includes('card-zh 预览.replay: the button label "重新播放这一整段从头开始的入场动画和退场的动画" is wider than the 20 a button label may be'), result.err);
  });

  test('a plan edited by hand: two panels given one Subject key, or an entry that is not one, is refused with a line each', () => {
    run(['dialkit-export.json']);
    fillKeys();
    const data = plan();
    data.panels.chip.subjects = { lamp: 'Chip' };
    data.panels.chip.controls.gap.subject = 'lamp';
    data.panels.lamp.controls['light.power'] = null;
    writePlan(data);
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 1, result.out);
    assert.ok(result.err.includes('chip: the Subject key "lamp" is also one of lamp\'s; give one of them another'), result.err);
    assert.ok(result.err.includes('lamp light.power: is not an entry (an object with subject, key, section and label; { "replay": true }; or { "drop": "…" })'), result.err);
    assert.equal(exists('dialstudio/works'), false);
  });

  test('a second run refuses to write over the Subjects it wrote', () => {
    run(['dialkit-export.json']);
    fillKeys();
    run(['dialkit-export.json', '--write']);
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 1);
    assert.ok(result.err.includes('card: dialstudio/works/default/card.json already exists'), result.err);
  });

  test('--export-script: reads every panel and every stored DialKit entry, and nothing else', () => {
    const script = run(['--export-script']).out;
    const panels = [{ id: 'card-zh', name: '卡片', kind: undefined, controls: [{ type: 'slider', path: 'a', label: 'a', min: 0, max: 1, step: 0.1, shortcut: {} }], values: { a: 0.5 } }];
    const items = { 'dialkit:card-zh': '{"version":1,"values":{"a":0.5}}', 'dialkit:card-zh:thumbnails': '{}', theme: 'dark' };
    const store = { getPanels: () => panels, defaultValues: new Map([['card-zh', { a: 0.2 }]]) };
    const localStorage = { get length() { return Object.keys(items).length; }, key: (i) => Object.keys(items)[i], getItem: (k) => items[k] };
    const context = { localStorage, location: { href: 'http://localhost:3000/' }, [Symbol.for('dialkit.v2.DialStore')]: store };
    context.globalThis = context;
    const data = vm.runInNewContext(script, context);
    assert.equal(data.format, 'dialkit-export');
    assert.deepEqual(JSON.parse(JSON.stringify(data.panels)), [{ id: 'card-zh', name: '卡片', kind: 'panel', controls: [{ type: 'slider', path: 'a', label: 'a', min: 0, max: 1, step: 0.1 }], values: { a: 0.5 }, defaults: { a: 0.2 } }]);
    assert.deepEqual(Object.keys(data.storage), ['dialkit:card-zh']);
  });
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
console.log(`${passed} migrate tests passed`);
