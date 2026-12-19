// Run after npm run build. `mallestudio add` (Ticket #9) on a copy of a fixture project (scripts/fixtures/cli-add):
// one command puts the declaration in the source, the label, hint and Section in the Subject file, and prints the
// path to read the value by. Asserts the source text, the JSON and the output; a refused command changes nothing.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-add-')));
const project = path.join(scratch, 'project');
fs.cpSync(path.join(root, 'scripts/fixtures/cli-add'), project, { recursive: true });
const works = path.join(project, 'dialstudio/works/default');
const source = (file) => fs.readFileSync(path.join(project, 'src', file), 'utf8');
const file = (subject) => JSON.parse(fs.readFileSync(path.join(works, `${subject}.json`), 'utf8'));
const exists = (subject) => fs.existsSync(path.join(works, `${subject}.json`));

function run(args, cwd = project) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}
function ok(args) {
  const result = run(args);
  assert.equal(result.code, 0, `mallestudio ${args.join(' ')} exits 0 (stderr: ${result.err})`);
  assert.equal(result.err, '', `mallestudio ${args.join(' ')} prints nothing to stderr`);
  return result.out;
}
/** Every file of the project, by path, so a refused command can be shown to change none. */
function snapshot() {
  const out = {};
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else out[path.relative(project, full)] = fs.readFileSync(full, 'utf8');
    }
  };
  visit(project);
  return out;
}
function fails(args, message, code = 1) {
  const before = snapshot();
  const result = run(args);
  assert.equal(result.code, code, `mallestudio ${args.join(' ')} exits ${code} (stdout: ${result.out}, stderr: ${result.err})`);
  assert.equal(result.out, '', `mallestudio ${args.join(' ')} prints nothing to stdout`);
  assert.equal(result.err, message + '\n', `mallestudio ${args.join(' ')} says why`);
  assert.deepEqual(snapshot(), before, `mallestudio ${args.join(' ')} leaves the source and every Subject file as they were`);
}

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('add: two Subjects sharing a module cannot overwrite each other’s declarations', () => {
    const target = path.join(scratch, 'shared-source');
    fs.cpSync(project, target, { recursive: true });
    const inject = path.join(scratch, 'second-add.cjs');
    fs.writeFileSync(inject, `
      const fs = require('node:fs');
      const path = require('node:path');
      const { execFileSync } = require('node:child_process');
      const mkdir = fs.mkdirSync;
      let added = false;
      fs.mkdirSync = function (dir, ...args) {
        // The first CLI has read App.tsx. Let the second finish before the first can publish.
        if (!added && dir === path.resolve('dialstudio/works/default')) {
          added = true;
          execFileSync(process.execPath, [process.argv[1], 'add', 'card.pad', 'slider', '8', '0', '32', '1', '--label', '内边距']);
        }
        return mkdir(dir, ...args);
      };
    `);
    const result = spawnSync(process.execPath, ['--require', inject, cli, 'add', 'hero.gap', 'slider', '8', '0', '32',
      '--label', '间距', '--section', '布局'], { cwd: target, encoding: 'utf8' });
    const dir = path.join(target, 'dialstudio/works/default');
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'card.json'), 'utf8')).values.pad, 8);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /App\.tsx.*changed on disk/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'hero.json'), 'utf8')), file('hero'));
    const after = fs.readFileSync(path.join(target, 'src/App.tsx'), 'utf8');
    assert.match(after, /pad: \[8, 0, 32, 1\]/);
    assert.doesNotMatch(after, /gap:/);
  });

  test('add: a page edit while staging preserves the drag and cancels the source edit', () => {
    const target = path.join(scratch, 'concurrent');
    fs.cpSync(project, target, { recursive: true });
    const inject = path.join(scratch, 'edit.cjs');
    fs.writeFileSync(inject, `
      const fs = require('node:fs');
      const write = fs.writeFileSync;
      fs.writeFileSync = function (name, ...args) {
        write(name, ...args);
        if (name.endsWith('.tmp') && name.includes('App.tsx.')) {
          const file = 'dialstudio/works/default/hero.json';
          const data = JSON.parse(fs.readFileSync(file, 'utf8'));
          data.values.size = 75;
          write(file, JSON.stringify(data));
        }
      };
    `);
    const result = spawnSync(process.execPath, ['--require', inject, cli, 'add', 'hero.gap', 'slider', '8', '0', '32',
      '--label', '间距', '--section', '布局'], { cwd: target, encoding: 'utf8' });
    const dir = path.join(target, 'dialstudio/works/default');
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /hero.json changed while adding/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'hero.json'), 'utf8')), { ...file('hero'), values: { size: 75 } });
    assert.deepEqual(fs.readdirSync(dir).sort(), ['backdrop.json', 'hero.json']);
    assert.equal(fs.readFileSync(path.join(target, 'src/App.tsx'), 'utf8'), source('App.tsx'));
  });

  test('add: the declaration goes into the Subject\'s config in the source, found by key', () => {
    const out = ok(['add', 'hero.gap', 'slider', '8', '0', '32', '--label', '间距', '--section', '布局', '--hint', '标题与正文之间']);
    assert.equal(out, 'added hero.gap slider 8 (0..32 step 1) "间距" in section "布局" (src/App.tsx:10)\nin code: hero.gap\n');
    assert.ok(source('App.tsx').includes([
      "  const hero = useDialKit('Hero', {",
      '    size: [40, 0, 100],',
      '    gap: [8, 0, 32],',
      "  }, { id: 'hero' });",
    ].join('\n')), source('App.tsx'));
  });

  test('add: the Subject file gets the label, hint and Section, and the value, default and declaration', () => {
    const hero = file('hero');
    assert.deepEqual(hero.structure, {
      sections: [{ label: '布局', controls: ['size', 'gap'] }],
      controls: { size: { label: '大小' }, gap: { label: '间距', hint: '标题与正文之间' } },
    });
    assert.equal(hero.values.gap, 8);
    assert.equal(hero.values.size, 60, 'the other values are kept');
    assert.equal(hero.defaults.gap, 8);
    assert.deepEqual(hero.declared.controls.gap, { type: 'slider', min: 0, max: 32, step: 1 });
    assert.deepEqual(Object.keys(hero), ['values', 'defaults', 'declared', 'structure'], 'the fields keep their order');
    assert.equal(ok(['list', 'hero']), 'hero "Hero"\n  section "布局"\n    size "大小" = 60 (default 40) slider 0..100 step 1\n    gap "间距" = 8 (default) slider 0..32 step 1 hint "标题与正文之间"\n');
    assert.equal(ok(['set', 'hero.gap', '12']), 'hero.gap 8 → 12\n', 'set works on it at once, page or not');
  });

  test('add: a new Section is made at the end; no --section leaves the control out of every Section', () => {
    ok(['add', 'hero.weight', 'slider', '400', '100', '900', '100', '--label', '字重', '--section', '文字']);
    ok(['add', 'hero.lead', 'slider', '1.4', '1', '2', '--label', '行高']);
    const hero = file('hero');
    assert.deepEqual(hero.structure.sections, [{ label: '布局', controls: ['size', 'gap'] }, { label: '文字', controls: ['weight'] }]);
    assert.deepEqual(hero.declared.controls.weight, { type: 'slider', min: 100, max: 900, step: 100 });
    assert.deepEqual(hero.declared.controls.lead, { type: 'slider', min: 1, max: 2, step: 0.01 });
    assert.ok(source('App.tsx').includes('    gap: [8, 0, 32],\n    weight: [400, 100, 900, 100],\n    lead: [1.4, 1, 2],\n  }, {'));
  });

  test('add: a config held in a constant is changed where it is defined; a Subject with no file yet gets one', () => {
    assert.equal(exists('card'), false);
    const out = ok(['add', 'card.shadow', 'toggle', 'true', '--label', '阴影']);
    assert.equal(out, 'added card.shadow toggle true "阴影" (src/App.tsx:5)\nin code: params.shadow\n');
    assert.ok(source('App.tsx').includes('const CARD = {\n  radius: [12, 0, 48],\n  shadow: true,\n};'));
    assert.deepEqual(file('card'), {
      values: { shadow: true },
      defaults: { shadow: true },
      declared: { label: 'Card', controls: { shadow: { type: 'toggle' } } },
      structure: { controls: { shadow: { label: '阴影' } } },
    });
  });

  test('add: retargeting an import or re-export during staging leaves its old config untouched', () => {
    for (const entry of ['Title.tsx', 'reexport.ts', 'subject-id.ts']) {
      const copy = path.join(scratch, 'retargeted-' + entry);
      fs.cpSync(project, copy, { recursive: true });
      const sourceDir = path.join(copy, 'src');
      let change = source('Title.tsx').replace("'Title', TITLE,", "'Title', { size: 24 },");
      if (entry === 'reexport.ts') {
        change = 'export const TITLE = { size: 24 };';
        fs.writeFileSync(path.join(sourceDir, 'Title.tsx'), source('Title.tsx').replace("'./config'", "'./reexport'"));
        fs.writeFileSync(path.join(sourceDir, entry), "export { TITLE } from './config';");
      } else if (entry === 'subject-id.ts') {
        change = "export const id = 'other';";
        fs.writeFileSync(path.join(sourceDir, 'Title.tsx'), "import { id } from './subject-id';\n" +
          source('Title.tsx').replace("id: 'title'", "id"));
        fs.writeFileSync(path.join(sourceDir, entry), "export const id = 'title';");
      }
      const inject = path.join(scratch, 'switch-import.cjs');
      fs.writeFileSync(inject, `
        const fs = require('node:fs');
        const write = fs.writeFileSync;
        fs.writeFileSync = function (name, ...args) {
          write(name, ...args);
          if (name.endsWith('.tmp') && name.includes('config.ts.')) write('src/${entry}', ${JSON.stringify(change)});
        };
      `);
      const changed = spawnSync(process.execPath, ['--require', inject, cli, 'add', 'title.weight', 'slider', '400',
        '100', '900', '100', '--label', '字重'], { cwd: copy, encoding: 'utf8' });
      assert.equal(changed.status, 1, 'a change of config must cancel the edit to the old import');
      assert.ok(changed.stderr.includes(entry), changed.stderr);
      assert.match(changed.stderr, /changed on disk/);
      assert.equal(fs.readFileSync(path.join(sourceDir, entry), 'utf8'), change);
      assert.equal(fs.readFileSync(path.join(sourceDir, 'config.ts'), 'utf8'), source('config.ts'));
      assert.ok(!fs.existsSync(path.join(copy, 'dialstudio/works/default/title.json')));
    }
  });

  test('add: an unchanged importing module uses the edited declaration', () => {
    assert.equal(ok(['add', 'title.weight', 'slider', '400', '100', '900', '100', '--label', '字重']), 'added title.weight slider 400 (100..900 step 100) "字重" (src/config.ts:3)\nin code: title.weight\n');
    assert.equal(source('config.ts'), 'export const TITLE = {\n  size: [40, 0, 100],\n  weight: [400, 100, 900, 100],\n};\n');
  });

  test('add: a Subject declared in two places gets the control in both, so they stay one declaration', () => {
    ok(['add', 'twin.pad', 'slider', '2', '0', '8', '--label', '内距']);
    assert.equal(source('Twice.tsx').split("useDialKit('Twin', { gap: [4, 0, 10], pad: [2, 0, 8] }, { id: 'twin' })").length, 3);
  });

  test('add: vanilla createDialKit, a one-line config; the code path reads .values', () => {
    const out = ok(['add', 'backdrop.tint', 'color', '#223344', '--label', '底色']);
    assert.equal(out, 'added backdrop.tint color "#223344" "底色" (src/scene.js:3)\nin code: backdrop.values.tint\n');
    assert.ok(source('scene.js').includes("createDialKit('Backdrop', { blur: [4, 0, 20], tint: '#223344' }, { id: 'backdrop' });"));
    const backdrop = file('backdrop');
    assert.deepEqual(backdrop.structure, { controls: { tint: { label: '底色' } } }, 'a structure is made for a file without one');
    assert.deepEqual(backdrop.declared.controls.tint, { type: 'color' });
  });

  test('add: every control type DialKit has', () => {
    ok(['add', 'backdrop.caption', 'text', '你好', '--label', '文案']);
    ok(['add', 'backdrop.code', 'text', '#fff', '--label', '色号']);
    ok(['add', 'backdrop.blend', 'select', 'normal', 'multiply=正片叠底', '--default', 'multiply', '--label', '混合']);
    ok(['add', 'backdrop.photo', 'image', 'a.jpg', 'b.jpg', '--label', '图片']);
    ok(['add', 'backdrop.upload', 'image', '--label', '上传']);
    // The command the refusal of `pad` suggests (#56) adds the position as a pair.
    ok(['add', 'backdrop.focus', 'pair', 'focusX=0,-1,1,0.01', 'focusY=0,-1,1,0.01', '--names', 'X,Y', '--label', '焦点']);
    ok(['add', 'backdrop.enter', 'transition', '--label', '入场']);
    ok(['add', 'backdrop.exit', 'transition', '{"type":"easing","duration":0.2,"ease":[0.4,0,1,1]}', '--label', '退场']);
    ok(['add', 'backdrop.shuffle', 'action', '--label', '打乱']);
    ok(['add', 'backdrop.dim', 'toggle', '--label', '变暗']);
    ok(['add', 'backdrop.fill', 'color', '--label', '填充']);
    const text = source('scene.js');
    for (const declaration of [
      "caption: '你好'",
      "code: { type: 'text', default: '#fff' }",
      "blend: { type: 'select', options: ['normal', { value: 'multiply', label: '正片叠底' }], default: 'multiply' }",
      "photo: { type: 'image', options: ['a.jpg', 'b.jpg'] }",
      "upload: { type: 'image' }",
      "focus: { type: 'pair', of: { focusX: [0, -1, 1, 0.01], focusY: [0, -1, 1, 0.01] } }",
      "enter: { type: 'spring', visualDuration: 0.3, bounce: 0.2 }",
      "exit: { type: 'easing', duration: 0.2, ease: [0.4, 0, 1, 1] }",
      "shuffle: { type: 'action' }",
      'dim: false',
      "fill: '#000000'",
    ]) assert.ok(text.includes(declaration), `the source declares ${declaration}`);
    const { values, declared, structure } = file('backdrop');
    assert.deepEqual(values, {
      blur: 4, tint: '#223344', caption: '你好', code: '#fff', blend: 'multiply', photo: 'a.jpg', upload: '',
      focusX: 0, focusY: 0, enter: { type: 'spring', visualDuration: 0.3, bounce: 0.2 },
      exit: { type: 'easing', duration: 0.2, ease: [0.4, 0, 1, 1] }, dim: false, fill: '#000000',
    }, 'a button holds no value');
    assert.deepEqual(declared.controls.blend, { type: 'select', options: ['normal', { value: 'multiply', label: '正片叠底' }] });
    assert.deepEqual(declared.controls.upload, { type: 'image' });
    assert.equal(declared.controls.shuffle, undefined, 'a button is not in the declaration the commands check values against');
    assert.equal(structure.controls.shuffle.label, '打乱', 'but it has a label');
    assert.equal(ok(['get', 'backdrop.blend']), 'backdrop.blend = "multiply" (default)\n');
  });

  test('add --json: the same, structured', () => {
    const out = JSON.parse(ok(['add', 'backdrop.grain', 'slider', '0.2', '0', '1', '--label', '颗粒', '--section', '质感', '--json']));
    assert.deepEqual(out, { path: 'backdrop.grain', code: 'backdrop.values.grain', type: 'slider', default: 0.2, label: '颗粒', hint: null, section: '质感', file: 'src/scene.js', line: 3 });
  });

  test('add: refused with one actionable line, the source and every file untouched', () => {
    fails(['add', 'hero.size', 'slider', '1', '0', '2', '--label', '大小'], 'error: hero already has a control "size" (src/App.tsx:10)');
    fails(['add', 'backdrop.tint', 'toggle', '--label', '色'], 'error: backdrop already has a control "tint" (src/scene.js:3)');
    fails(['add', 'hero.Gap 2', 'toggle', '--label', '间'], 'error: control key "Gap 2" must be letters, digits and "_", starting with a letter');
    fails(['add', 'hero.2x', 'toggle', '--label', '间'], 'error: control key "2x" must be letters, digits and "_", starting with a letter');
    fails(['add', 'hero.x', 'dial', '--label', '间'], 'error: unknown control type "dial"; use slider, toggle, text, color, select, image, pair, transition, seed or action', 2);
    fails(['add', 'hero.x', 'slider', '120', '0', '100', '--label', '间'], 'error: hero.x: default 120 is outside 0..100');
    fails(['add', 'hero.x', 'slider', '5', '10', '0', '--label', '间'], 'error: hero.x: min 10 is not below max 0');
    fails(['add', 'hero.x', 'slider', '5', '0', '10', '-1', '--label', '间'], 'error: hero.x: step -1 must be a number above 0');
    fails(['add', 'hero.x', 'slider', 'big', '0', '10', '--label', '间'], 'error: hero.x: slider takes <default> <min> <max> [<step>], numbers; got big 0 10');
    fails(['add', 'hero.x', 'slider', '5', '--label', '间'], 'error: hero.x: slider takes <default> <min> <max> [<step>], numbers; got 5');
    fails(['add', 'hero.x', 'toggle', 'maybe', '--label', '间'], 'error: hero.x: toggle takes true or false, got "maybe"');
    fails(['add', 'hero.x', 'color', 'bluish', '--label', '间'], 'error: hero.x: "bluish" is not a color (use #rrggbb, rgb(), hsl() or oklch(), or a color token as var(--name))');
    fails(['add', 'hero.x', 'select', '--label', '间'], 'error: hero.x: select needs at least one option: select <option> [<option>...], each value or value=label');
    fails(['add', 'hero.x', 'select', 'a', 'a', '--label', '间'], 'error: hero.x: option "a" is listed twice');
    fails(['add', 'hero.x', 'select', 'a', 'b', '--default', 'c', '--label', '间'], 'error: hero.x: default "c" is not an option (a, b)');
    // The XY pad was removed (#56): the refusal gives the pair that adds the same position.
    fails(['add', 'hero.offset', 'pad', '--label', '偏移'], 'error: the XY pad (pad) was removed; add a position as a pair of two values read by their own keys: mallestudio add hero.offset pair offsetX=0,-1,1,0.01 offsetY=0,-1,1,0.01 --names 水平,垂直 --label <label>', 2);
    fails(['add', 'hero.x', 'transition', 'fast', '--label', '间'], 'error: hero.x: a transition is JSON, e.g. {"type":"spring","visualDuration":0.3,"bounce":0.2}');
    fails(['add', 'hero.x', 'action', 'go', '--label', '间'], 'error: hero.x: action takes no value, got go');
    // Playback is the play bar's (Ticket #24): a button named for it is refused by its key or by its label.
    const playbar = 'belongs in the play bar at the bottom of the stage, not in the sidebar: use usePlaybar / createPlaybar (or usePlaybarReplay / createPlaybarReplay for a page that can only start over, which puts replay in the title bar)';
    fails(['add', 'hero.replay', 'action', '--label', '再来'], `error: hero.replay: a play, pause or replay button ${playbar}`);
    fails(['add', 'hero.PlayPause', 'action', '--label', '切换'], `error: hero.PlayPause: a play, pause or replay button ${playbar}`);
    fails(['add', 'hero.go', 'action', '--label', '重 播'], `error: hero.go: a play, pause or replay button ${playbar}`);
    fails(['add', 'hero.go', 'action', '--label', 'Play'], `error: hero.go: a play, pause or replay button ${playbar}`);
    fails(['add', 'hero.go', 'action', '--label', '播放/暂停'], `error: hero.go: a play, pause or replay button ${playbar}`);
    fails(['add', 'hero.x', 'toggle'], 'error: hero.x needs --label <label>: the name people see in the sidebar', 2);
    fails(['add', 'hero.x', 'toggle', '--label', '  '], 'error: hero.x: the label is empty');
    fails(['add', 'hero.x', 'toggle', '--label', '间', '--section', ''], 'error: hero.x: the Section label is empty');
    fails(['add', 'hero.x', '--label', '间'], 'error: hero.x needs a type; usage: mallestudio add <subject.control> <type> [<value>...] --label <label> [--section <Section>] [--hint <hint>]', 2);
    fails(['add', 'heor.x', 'toggle', '--label', '间'], 'error: no Subject "heor" in the source; did you mean hero?');
    fails(['add', 'zzz.x', 'toggle', '--label', '间'], 'error: no Subject "zzz" in the source (Subjects: backdrop, card, dynamic, hero, title, twin); to make one: mallestudio add zzz --label <English label> --file <file>');
    fails(['add', 'dynamic.x', 'toggle', '--label', '间'],
      'error: dynamic\'s config is not an object literal the command can change (src/App.tsx:24); write x: false into it by hand, then run the same command with --no-code to record the rest');
  });

  test('add --no-code: for a config written by hand, records the label, Section and value only', () => {
    const before = source('App.tsx');
    const out = ok(['add', 'dynamic.x', 'toggle', '--label', '间', '--section', '其他', '--no-code']);
    assert.equal(out, 'recorded dynamic.x toggle false "间" in section "其他" (source not changed: declare x: false in it)\nin code: dynamic.x\n');
    assert.equal(source('App.tsx'), before);
    assert.deepEqual(file('dynamic'), {
      values: { x: false },
      defaults: { x: false },
      declared: { label: 'Dynamic', controls: { x: { type: 'toggle' } } },
      structure: { sections: [{ label: '其他', controls: ['x'] }], controls: { x: { label: '间' } } },
    });
  });

  test('add <subject>: a new Subject next to the only one in a file, or after the imports of a vanilla file', () => {
    let out = ok(['add', 'panel', '--label', 'Panel', '--file', 'src/extra.js']);
    assert.equal(out, 'added Subject panel "Panel" (src/extra.js:3)\nadd controls: mallestudio add panel.<control> <type> ... --label <label>\n');
    assert.equal(source('extra.js'), [
      "import { createDialRoot, createDialKit } from 'mallestudio/vanilla';",
      '',
      "const panel = createDialKit('Panel', {}, { id: 'panel' });",
      '',
      'createDialRoot();',
      '',
    ].join('\n'));
    assert.deepEqual(file('panel'), { values: {}, defaults: {}, declared: { label: 'Panel', controls: {} } });
    ok(['add', 'panel.size', 'slider', '10', '0', '20', '--label', '尺寸']);
    assert.ok(source('extra.js').includes("const panel = createDialKit('Panel', { size: [10, 0, 20] }, { id: 'panel' });"));

    out = ok(['add', 'fog', '--label', 'Fog', '--file', 'src/scene.js']);
    assert.equal(out, 'added Subject fog "Fog" (src/scene.js:4)\nadd controls: mallestudio add fog.<control> <type> ... --label <label>\n');
    assert.ok(source('scene.js').includes("}, { id: 'backdrop' });\nconst fog = createDialKit('Fog', {}, { id: 'fog' });\nbackdrop.subscribe"), source('scene.js'));
  });

  test('add <subject> --beside: in the same component as another Subject, a free name for the variable', () => {
    fs.appendFileSync(path.join(project, 'src/App.tsx'), 'export const footer = 1;\n');
    const out = ok(['add', 'footer', '--label', 'Footer', '--beside', 'hero']);
    assert.equal(out, 'added Subject footer "Footer" (src/App.tsx:15)\nadd controls: mallestudio add footer.<control> <type> ... --label <label>\n');
    assert.ok(source('App.tsx').includes("  }, { id: 'hero' });\n  const footerParams = useDialKit('Footer', {}, { id: 'footer' });\n  return <h1"), source('App.tsx'));
    assert.equal(ok(['add', 'footer.height', 'slider', '48', '0', '120', '--label', '高度']), 'added footer.height slider 48 (0..120 step 10) "高度" (src/App.tsx:15)\nin code: footerParams.height\n');
  });

  test('add <subject>: refused when it cannot be placed safely, with the line to write by hand', () => {
    fails(['add', 'banner', '--label', 'Banner', '--file', 'src/Page.tsx'],
      'error: src/Page.tsx has no Subject to put banner beside, and a hook must go inside a component; add this line to the component that uses it: const banner = useDialKit(\'Banner\', {}, { id: \'banner\' }); (import { useDialKit } from \'mallestudio\')');
    fails(['add', 'banner', '--label', 'Banner', '--file', 'src/App.tsx'], 'error: src/App.tsx declares several Subjects (hero, footer, card, dynamic); say which one the new one goes beside: --beside <subject>');
    fails(['add', 'hero', '--label', 'Another', '--file', 'src/extra.js'], 'error: Subject "hero" already exists (src/App.tsx:9)');
    fails(['add', 'bad key', '--label', 'Bad', '--file', 'src/extra.js'], 'error: Subject key "bad key" must be up to 64 letters, digits, "-" and "_", starting with a letter');
    fails(['add', 'banner', '--file', 'src/extra.js'], 'error: banner needs --label <English label>: the name people see in the sidebar', 2);
    fails(['add', 'banner', '--label', 'Banner'], 'error: say where the new Subject goes: --file <file> or --beside <subject> (one of them)', 2);
    fails(['add', 'banner', '--label', 'Banner', '--file', 'src/extra.js', '--beside', 'hero'], 'error: say where the new Subject goes: --file <file> or --beside <subject> (one of them)', 2);
    fails(['add', 'banner', '--label', 'Banner', '--file', 'src/nope.js'], 'error: no file src/nope.js');
  });

  test('add: a color whose default is one of the page\'s color tokens, before the page has listed them (#25)', () => {
    const out = ok(['add', 'backdrop.edge', 'color', 'var(--brand)', '--label', '描边']);
    assert.equal(out, 'added backdrop.edge color "var(--brand)" "描边" (src/scene.js:3)\nin code: backdrop.values.edge\n');
    // A bare 'var(--brand)' would be a text control, so the reference is declared in the explicit form.
    assert.ok(source('scene.js').includes("edge: { type: 'color', default: 'var(--brand)' }"), source('scene.js'));
    const backdrop = file('backdrop');
    assert.equal(backdrop.values.edge, 'var(--brand)');
    assert.equal(backdrop.defaults.edge, 'var(--brand)');
    assert.deepEqual(backdrop.declared.controls.edge, { type: 'color' });
    fails(['add', 'backdrop.rim', 'color', 'var(brand)', '--label', '边'], 'error: backdrop.rim: "var(brand)" is not a color (use #rrggbb, rgb(), hsl() or oklch(), or a color token as var(--name))');
  });

  console.log(`✓ ${passed} add tests passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
