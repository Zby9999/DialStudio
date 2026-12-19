// Run after npm run build. Organizing (Ticket #10) on a copy of a fixture project (scripts/fixtures/cli-organize):
// moving, ordering, relabelling and Sections change only `structure` in the Subject file, never the source; copying
// a Subject declares a new one beside it with the same controls and its own values; the capacity limits refuse what
// would overfill a Section or a Subject, and `list` points out what is at or over them. Asserts the output, the JSON
// and the source; a refused command changes nothing.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-organize-')));
const project = path.join(scratch, 'project');
fs.cpSync(path.join(root, 'scripts/fixtures/cli-organize'), project, { recursive: true });
const works = path.join(project, 'dialstudio/works/default');
const source = (file) => fs.readFileSync(path.join(project, 'src', file), 'utf8');
const file = (subject) => JSON.parse(fs.readFileSync(path.join(works, `${subject}.json`), 'utf8'));

function run(args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}
function ok(args) {
  const result = run(args);
  assert.equal(result.code, 0, `mallestudio ${args.join(' ')} exits 0 (stderr: ${result.err})`);
  assert.equal(result.err, '', `mallestudio ${args.join(' ')} prints nothing to stderr`);
  return result.out;
}
/** Every file of the project, by path. */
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
const sourceFiles = () => Object.fromEntries(Object.entries(snapshot()).filter(([name]) => name.startsWith('src')));
function fails(args, message, code = 1) {
  const before = snapshot();
  const result = run(args);
  assert.equal(result.code, code, `mallestudio ${args.join(' ')} exits ${code} (stdout: ${result.out}, stderr: ${result.err})`);
  assert.equal(result.out, '', `mallestudio ${args.join(' ')} prints nothing to stdout`);
  assert.equal(result.err, `error: ${message}\n`, `mallestudio ${args.join(' ')} says why`);
  assert.deepEqual(snapshot(), before, `mallestudio ${args.join(' ')} leaves the source and every Subject file as they were`);
}
/** Each Section of a Subject as `label: key key`, loose controls first as `-: key key`. */
const sections = (subject) => {
  const listed = JSON.parse(ok(['list', subject, '--json'])).subjects[0];
  const loose = listed.controls.filter((control) => control.section === null).map((control) => control.key);
  return [`-: ${loose.join(' ')}`, ...listed.sections.map((section) => `${section.label}: ${section.controls.join(' ')}`)];
};

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('add: a control that would make a Section hold more than 12 controls, or a Subject more than 8 Sections, is refused', () => {
    fails(['add', 'full.x', 'slider', '0', '0', '1', '--label', '叉', '--section', '一'],
      'full.x: Section "一" of full already has 12 controls, the most a Section holds; put it in another Section, or move one out first');
    fails(['add', 'full.x', 'slider', '0', '0', '1', '--label', '叉', '--section', '九'],
      'full.x: full already has 8 Sections, the most a Subject holds; put it in one of them');
  });

  test('list: points out each Subject and Section at a limit (full) or past it (over)', () => {
    assert.match(ok(['list', '--brief', 'full']), /full "Full" \(8 Sections: full\)\n  e "E" slider\n  section "一" \(12 controls: full\)/);
    const out = ok(['list', 'full']);
    assert.ok(out.startsWith('full "Full" (8 Sections: full)\n  e "E" = 0 (default) slider 0..1 step 0.01\n  section "一" (12 controls: full)\n    c1 "C1"'), out);
    assert.ok(out.includes('\n  section "二"\n    d1 "D1"'), `a Section below the limit is not marked: ${out}`);
    assert.ok(ok(['list', 'hero']).startsWith('hero "Hero"\n'), 'a Subject below the limit is not marked');
    const json = JSON.parse(ok(['list', 'full', '--json'])).subjects[0];
    assert.equal(json.capacity, 'full');
    assert.deepEqual(json.sections.map((section) => section.capacity), ['full', null, null, null, null, null, null, null]);
    assert.equal(JSON.parse(ok(['list', 'hero', '--json'])).subjects[0].capacity, null);

    // A hand-edited file can be past both limits.
    const over = file('full');
    over.structure.sections[0].controls.push('d7');
    over.declared.controls.f = over.declared.controls.e;
    over.values.f = 0;
    over.structure.sections.push({ label: '九', controls: ['e'] }, { label: '十', controls: ['f'] });
    fs.writeFileSync(path.join(works, 'over.json'), JSON.stringify(over));
    try {
      const text = ok(['list', 'over']);
      assert.ok(text.startsWith('over "Full" (9 Sections: over the limit of 8)\n  section "一" (13 controls: over the limit of 12)\n'), text);
      const listed = JSON.parse(ok(['list', 'over', '--json'])).subjects[0];
      assert.equal(listed.capacity, 'over');
      assert.equal(listed.sections[0].capacity, 'over');
    } finally {
      fs.rmSync(path.join(works, 'over.json'));
    }
  });

  test('brief confirmations preserve the edit and every refusal', () => {
    const before = file('hero');
    assert.equal(ok(['section', '--brief', 'hero', '布局', '--collapsed']), 'ok\n');
    assert.equal(file('hero').structure.sections[0].collapsed, true);
    assert.equal(ok(['section', '--brief', 'hero', '布局', '--expanded']), 'ok\n');
    assert.deepEqual(file('hero'), before);
    fails(['move', '--brief', 'hero.size', 'card.radius', '--section', '布局'],
      'move controls of one Subject at a time (hero.size, card.radius)', 2);
    fails(['label', '--brief', 'hero.size', '尺寸', '--json'], 'give --brief or --json, not both', 2);
  });

  test('move: later keys inherit the first Subject, with identical output and files for bare and qualified names', () => {
    const hero = path.join(works, 'hero.json');
    const original = fs.readFileSync(hero);
    function move(...args) {
      const out = ok(['move', 'hero.visible', ...args]);
      const files = snapshot();
      fs.writeFileSync(hero, original);
      return { out, files };
    }

    assert.deepEqual(move('tint', 'gap', '--section', '阴影'), move('hero.tint', 'hero.gap', '--section', '阴影'));
    const before = move('hero.tint', 'hero.gap', '--before', 'hero.size');
    assert.equal(before.out, 'moved hero.visible, hero.tint, hero.gap into section "布局", before hero.size\n');
    assert.deepEqual(move('tint', 'hero.gap', '--before', 'size'), before);
    assert.deepEqual(move('tint', 'gap', '--after', 'hero.size', '--json'),
      move('hero.tint', 'hero.gap', '--after', 'hero.size', '--json'));
  });

  test('move: into a Section, before or after a control, out of any Section; only the structure changes', () => {
    const code = sourceFiles();
    const { values, defaults, declared } = file('hero');
    assert.equal(ok(['move', 'hero.visible', '--section', '布局']), 'moved hero.visible into section "布局"\n');
    assert.deepEqual(sections('hero'), ['-: ', '布局: size gap visible', '外观: tint']);
    // The last control out of a Section takes the Section with it.
    assert.equal(ok(['move', 'hero.tint', '--section', '布局', '--before', 'hero.size']), 'moved hero.tint into section "布局", before hero.size\n');
    assert.deepEqual(sections('hero'), ['-: ', '布局: tint size gap visible']);
    assert.deepEqual(file('hero').structure.sections, [{ label: '布局', controls: ['tint', 'size', 'gap', 'visible'] }]);
    // Without --section, a control moves within the Section of the one it goes before or after.
    assert.equal(ok(['move', 'hero.gap', '--after', 'tint']), 'moved hero.gap into section "布局", after hero.tint\n');
    assert.deepEqual(sections('hero'), ['-: ', '布局: tint gap size visible']);
    // A new Section label makes the Section.
    assert.equal(ok(['move', 'hero.visible', 'hero.tint', '--section', '外观']), 'moved hero.visible, hero.tint into section "外观" (new)\n');
    assert.deepEqual(sections('hero'), ['-: ', '布局: gap size', '外观: visible tint']);
    assert.equal(ok(['move', 'hero.size', '--no-section']), 'moved hero.size out of its section\n');
    assert.deepEqual(sections('hero'), ['-: size', '布局: gap', '外观: visible tint']);
    const json = JSON.parse(ok(['move', 'hero.size', '--section', '布局', '--json']));
    assert.deepEqual(json, { subject: 'hero', moved: ['size'], section: '布局', sections: [{ label: '布局', controls: ['gap', 'size'] }, { label: '外观', controls: ['visible', 'tint'] }] });

    assert.deepEqual(sourceFiles(), code, 'the source is not touched');
    assert.deepEqual([file('hero').values, file('hero').defaults, file('hero').declared], [values, defaults, declared], 'no value, default or declaration changed');
  });

  test('move: refused with the reason when it names nothing to move, mixes Subjects, or points at a control elsewhere', () => {
    fails(['move', 'hero.size'], 'say where hero.size goes: --section <Section>, --no-section, or --before/--after <control>', 2);
    fails(['move', 'card', 'radius', '--section', '布局'], '"card" is a Subject; name a control, e.g. card.radius');
    fails(['move', 'hero.nope', '--section', '布局'], 'hero has no control "nope" (see: mallestudio list hero)');
    fails(['move', 'hero.size', 'gpa', '--section', '布局'], 'hero has no control "gpa"; did you mean hero.gap?');
    fails(['move', 'hero.size', 'card.radius', '--section', '布局'], 'move controls of one Subject at a time (hero.size, card.radius)', 2);
    fails(['move', 'hero.size', 'gap', 'card.radius', '--section', '布局'], 'move controls of one Subject at a time (hero.size, gap, card.radius)', 2);
    fails(['move', 'hero.size', 'gap', '--after', 'card.radius'], 'card.radius is in card, not hero');
    fails(['move', 'hero.size', 'gap', '--before', 'gap'], 'hero.gap is one of the controls being moved', 2);
    fails(['move', 'hero.size', '--section', '外观', '--before', 'hero.gap'], 'hero.gap is in section "布局", not "外观"');
    fails(['move', 'hero.size', '--before', 'hero.size'], 'hero.size can\'t go before itself', 2);
    fails(['move', 'hero.size', '--no-section', '--after', 'hero.gap'], 'controls in no Section keep the order the code declares them in; --no-section takes no --before or --after', 2);
    fails(['move', 'card.radius', '--before', 'card.radius2'], 'card has no control "radius2"; did you mean card.radius?');
  });

  test('move: refused when it would make a Section hold more than 12 controls or a Subject more than 8 Sections', () => {
    fails(['move', 'full.e', '--section', '一'],
      'full.e: Section "一" of full already has 12 controls, the most a Section holds; put it in another Section, or move one out first');
    fails(['move', 'full.e', 'full.d1', '--section', '一'],
      'full.e, full.d1: Section "一" of full already has 12 controls, the most a Section holds; put them in another Section, or move one out first');
    fails(['move', 'full.e', '--section', '九'], 'full.e: full already has 8 Sections, the most a Subject holds; put it in one of them');
    // Counted after the move: a control already in the Section adds nothing.
    fails(['move', 'full.c1', 'full.d1', 'full.d2', '--section', '一'],
      'full.c1, full.d1, full.d2: Section "一" of full already has 12 controls, the most a Section holds; put them in another Section, or move one out first');
    const twelve = Array.from({ length: 12 }, (_, i) => `full.c${i + 1}`);
    fails(['move', ...twelve, '--section', '二'],
      `${twelve.join(', ')}: Section "二" of full would hold 13 controls, more than the 12 a Section holds; put some in another Section`);
    // What leaves a Section makes room; a Section that empties makes room for a new one.
    ok(['move', 'full.c12', '--section', '二']);
    ok(['move', 'full.e', '--section', '一']);
    ok(['move', 'full.d7', '--section', '九']);
    assert.deepEqual(sections('full').slice(-2), ['七: d6', '九: d7']);
  });

  test('label, hint: change what the sidebar calls a control and what it shows on hover; only the structure changes', () => {
    const code = sourceFiles();
    const values = file('hero').values;
    assert.equal(ok(['label', 'hero.size', '字号']), 'hero.size "大小" → "字号"\n');
    assert.equal(ok(['hint', 'hero.gap', '标题与正文之间']), 'hero.gap hint "标题与正文之间"\n');
    assert.equal(ok(['hint', 'hero.size']), 'hero.size hint removed\n');
    assert.equal(ok(['hint', 'hero.visible', '  ']), 'hero.visible hint removed\n', 'blank text removes the hint too');
    assert.equal(ok(['hint', 'card.radius', ' 四角 ']), 'card.radius hint "四角"\n', 'a hint is trimmed');
    ok(['hint', 'card.radius']);
    assert.deepEqual(file('card').structure.controls.radius, { label: '圆角' });
    assert.deepEqual(file('hero').structure.controls.size, { label: '字号' });
    assert.deepEqual(file('hero').structure.controls.gap, { label: '间距', hint: '标题与正文之间' });
    assert.ok(ok(['list', '字号']).includes('size "字号" = 60 (default 40)'), 'list shows the new label');
    // A control with no structure entry yet gets one.
    assert.equal(ok(['label', 'full.e', '其他', '--json']), JSON.stringify({ path: 'full.e', label: '其他', from: 'E' }) + '\n');
    assert.deepEqual(sourceFiles(), code, 'the source is not touched');
    assert.deepEqual(file('hero').values, values, 'no value changed');

    fails(['label', 'hero.size'], 'usage: mallestudio label <subject.control> <label>', 2);
    fails(['label', 'hero.size', ' '], 'hero.size: the label is empty');
    fails(['label', 'hero', 'Hero title'], 'a Subject\'s label is declared in the source with its key (useDialKit("Hero title", …, { id: "hero" })); change it there');
    fails(['hint', 'hero.nope', '说明'], 'hero has no control "nope" (see: mallestudio list hero)');
  });

  test('section: rename, reorder, and start collapsed or open; only the structure changes', () => {
    const code = sourceFiles();
    const values = file('hero').values;
    assert.deepEqual(sections('hero'), ['-: ', '布局: gap size', '外观: visible tint']);
    assert.equal(ok(['section', 'hero', '布局', '--rename', '排版']), 'hero section "布局" → "排版"\n');
    assert.equal(ok(['section', 'hero', '外观', '--before', '排版']), 'hero section "外观" moved before "排版"\n');
    assert.deepEqual(sections('hero'), ['-: ', '外观: visible tint', '排版: gap size']);
    assert.equal(ok(['section', 'hero', '外观', '--after', '排版', '--collapsed']), 'hero section "外观" moved after "排版", starts collapsed\n');
    assert.deepEqual(file('hero').structure.sections, [{ label: '排版', controls: ['gap', 'size'] }, { label: '外观', controls: ['visible', 'tint'], collapsed: true }]);
    assert.ok(ok(['list', 'hero']).includes('\n  section "外观" collapsed\n    visible'), 'list says which Sections start collapsed');
    assert.deepEqual(JSON.parse(ok(['list', 'hero', '--json'])).subjects[0].sections.map((entry) => entry.collapsed ?? false), [false, true]);
    assert.equal(ok(['section', 'hero', '外观', '--expanded']), 'hero section "外观" starts open\n');
    assert.deepEqual(file('hero').structure.sections[1], { label: '外观', controls: ['visible', 'tint'] }, '--expanded clears the field');
    assert.deepEqual(sourceFiles(), code, 'the source is not touched');
    assert.deepEqual(file('hero').values, values, 'no value changed');

    fails(['section', 'hero', '外观'], 'say what to change: --rename <label>, --before/--after <Section>, --collapsed or --expanded', 2);
    fails(['section', 'hero', '颜色', '--collapsed'], 'hero has no section "颜色" (sections: 排版, 外观)');
    fails(['section', 'hero', '外观', '--rename', '排版'], 'hero already has a section "排版"');
    fails(['section', 'hero', '外观', '--before', '外观'], 'section "外观" can\'t go before itself', 2);
    fails(['section', 'hero', '外观', '--collapsed', '--expanded'], 'give --collapsed or --expanded, not both', 2);
  });

  test('copy: a new Subject beside the first, with the same controls, Sections and labels, a new key and its own values', () => {
    const hero = file('hero');
    const out = ok(['copy', 'hero', 'heroHover', '--label', 'Hero hover']);
    assert.equal(out, 'copied hero to heroHover "Hero hover" (src/App.tsx:14)\nin code: heroHover\n');
    assert.ok(source('App.tsx').includes([
      "  const hero = useDialKit('Hero', {",
      '    size: [40, 0, 100],',
      '    gap: [8, 0, 32],',
      "    tint: '#ff0000',",
      '    visible: true,',
      "  }, { id: 'hero' });",
      "  const heroHover = useDialKit('Hero hover', {",
      '    size: [40, 0, 100],',
      '    gap: [8, 0, 32],',
      "    tint: '#ff0000',",
      '    visible: true,',
      "  }, { id: 'heroHover' });",
      '  return',
    ].join('\n')), source('App.tsx'));
    const copy = file('heroHover');
    assert.deepEqual(copy, { ...hero, declared: { ...hero.declared, label: 'Hero hover' } }, 'the copy starts from the same values, defaults, declaration and structure');
    assert.deepEqual(ok(['get', 'heroHover']).split('\n').slice(1), ok(['get', 'hero']).split('\n').slice(1), 'list shows the same controls in the same Sections');

    // Its values are its own.
    ok(['set', 'heroHover.size', '10']);
    assert.equal(file('heroHover').values.size, 10);
    assert.equal(file('hero').values.size, hero.values.size, 'the original keeps its value');

    // A config kept in a constant is shared: the copy declares the same controls by naming it.
    assert.equal(ok(['copy', 'card', 'cardAlt', '--label', 'Card two', '--json']),
      JSON.stringify({ subject: 'cardAlt', from: 'card', label: 'Card two', code: 'cardAlt', file: 'src/App.tsx', line: 25 }) + '\n');
    assert.ok(source('App.tsx').includes("  const card = useDialKit('Card', CARD, { id: 'card' });\n  const cardAlt = useDialKit('Card two', CARD, { id: 'cardAlt' });\n"), source('App.tsx'));
    assert.equal(file('cardAlt').values.radius, 20);
  });

  test('copy: refused with the reason, changing nothing', () => {
    fails(['copy', 'hero', 'heroHover', '--label', 'Another'], 'Subject "heroHover" already exists (src/App.tsx:14)');
    fails(['copy', 'hero', 'heroPress'], 'heroPress needs --label <English label>: the name people see in the sidebar', 2);
    fails(['copy', 'hero'], 'usage: mallestudio copy <subject> <new key> --label <English label>', 2);
    fails(['copy', 'hero', '2x', '--label', 'Two'], 'Subject key "2x" must be up to 64 letters, digits, "-" and "_", starting with a letter');
    fails(['copy', 'heor', 'heroPress', '--label', 'Press'], 'no Subject "heor"; did you mean hero?');
    fails(['copy', 'hero', 'heroPress', '--label', ''], 'heroPress: the Subject label is empty');
    fs.rmSync(path.join(works, 'card.json'));
    fails(['copy', 'card', 'cardB', '--label', 'Card B'], 'card has no Subject file yet to copy values from; open the page with the dev server once');
  });
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
console.log(`cli organize: ${passed} passed`);
