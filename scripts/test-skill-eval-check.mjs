// Run after npm run build. The Skill eval's checker (issue #28): given a case from eval/skill/cases.json and the
// project before and after an agent worked on it, does the result match the reviewed answer (control type, Subject,
// Section), and did the agent leave alone what it must not touch? The "after" projects here are made the way an agent
// makes them: by running the real `mallestudio` commands, or editing the code, on a copy of the case's fixture.
// eval/skill/recorded/ adds after-states recorded by the runner (eval-skill.mjs). No agent runs here.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MAX_CONTROLS_PER_SECTION } from '../dist/store/index.js';
import { checkCase, loadCases, snapshot } from './lib/skill-eval.mjs';
import { optics, opticsSnapshot, checkOptics } from './lib/skill-optics.mjs';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const evalDir = path.join(root, 'eval/skill');
const frozen = loadCases(evalDir);
const { cases } = frozen;
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-eval-check-')));
const byId = new Map(cases.map((c) => [c.id, c]));

/** A fresh copy of a case's fixture, its snapshot before, and a way to act on it like an agent would. */
function project(id, answer) {
  const evalCase = answer ? { ...byId.get(id), answer } : byId.get(id);
  assert.ok(evalCase, `case ${id} exists`);
  const dir = fs.mkdtempSync(path.join(scratch, `${id}-`));
  fs.cpSync(path.join(evalDir, 'fixtures', evalCase.fixture), dir, { recursive: true });
  const before = snapshot(dir);
  const tryDialstudio = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' });
  return {
    tryDialstudio,
    dialstudio(...args) {
      const result = tryDialstudio(...args);
      assert.equal(result.status, 0, `mallestudio ${args.join(' ')}: ${result.stderr}${result.stdout}`);
    },
    edit(file, from, to) {
      const full = path.join(dir, file);
      const text = fs.readFileSync(full, 'utf8');
      assert.ok(text.includes(from), `${file} contains ${from}`);
      fs.writeFileSync(full, text.replace(from, to));
    },
    /** `reply` stands for what the agent said at the end (the runner records it). */
    check: (reply) => checkCase(evalCase, before, { ...snapshot(dir), reply }),
  };
}
const problems = (result) => result.problems.map((p) => `${p.kind}: ${p.message}`).join('\n');
function passes(result) {
  assert.deepEqual(result.problems, [], problems(result));
  assert.equal(result.pass, true);
}
function failsWith(result, kind, pattern) {
  assert.equal(result.pass, false, 'fails');
  assert.ok(result.problems.some((p) => p.kind === kind && pattern.test(p.message)), `a ${kind} problem matching ${pattern}, got:\n${problems(result)}`);
}

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('MalleStudio setup and comparison triggers reach all four rules in the first 20 lines', () => {
    const skill = fs.readFileSync(path.join(root, 'skills/mallestudio/SKILL.md'), 'utf8');
    const description = skill.split('\n')[2];
    for (const trigger of ['装上 mallestudio', 'MalleStudio', '调参工作台', 'Variants', 'Multiview', 'Studio', 'Dialstudio']) {
      assert.ok(description.includes(trigger), trigger);
    }
    const contract = skill.split('\n').slice(0, 20).join('\n');
    for (const term of ['/__dialstudio', '#panel', 'createDialRoot', 'mode="inline"', '.dialkit-panel-toolbar',
      '--dial-slate-', 'dialstudio/studio.json', 'Multiview', 'Variants', 'Seed', 'createDialKit', 'useStageAspect',
      'setStageAspect', 'mallestudio` CLI', 'localStorage']) assert.ok(contract.includes(term), term);
  });

  test('optics accepts native Works and rejects inline panels, galleries and fallback persistence', () => {
    const dir = path.join(scratch, 'optics');
    fs.cpSync(path.join(evalDir, 'fixtures', optics.cases[0].fixture), dir, { recursive: true });
    const init = spawnSync(process.execPath, [cli, 'init', '--no-start'], { cwd: dir, encoding: 'utf8' });
    assert.equal(init.status, 0, init.stderr);
    const works = Array.from({ length: 8 }, (_, i) => ({ id: 'plate' + i, title: 'Plate ' + (i + 1), url: '/?plate=' + (i + 1) }));
    const check = () => checkOptics({ ...opticsSnapshot(dir), reply: 'Open /__dialstudio' });
    const manifest = path.join(dir, 'dialstudio/studio.json');
    fs.writeFileSync(manifest, JSON.stringify({ works: works.map(work => ({ ...work, aspect: '3:4' })) }));
    passes(check());
    const page = path.join(dir, 'index.html');
    const original = fs.readFileSync(page, 'utf8');
    fs.writeFileSync(page, original.replace('<html>', '<html data-dialstudio-aspect="3:4">'));
    fs.appendFileSync(page, '<script>DialKit.setStageAspect("4:3")</script>');
    failsWith(check(), 'layout', /3:4 Stage/);
    fs.appendFileSync(page, '<script>DialKit.setStageAspect("3:4")</script>');
    passes(check());
    fs.appendFileSync(page, '<script>DialKit.setStageAspect("4:3")</script>');
    failsWith(check(), 'layout', /3:4 Stage/);
    fs.writeFileSync(page, original);
    fs.writeFileSync(manifest, JSON.stringify({ works }));
    failsWith(check(), 'layout', /3:4 Stage/);
    fs.appendFileSync(page, '<script>DialKit.setStageAspect("3:4")</script>');
    passes(check());
    for (const [trap, expected] of [
      ["DialKit.createDialRoot({ mode: 'inline', target: panel })", /custom sidebar/],
      ['<DialRoot mode="inline" />', /custom sidebar/],
      ['#panel .dialkit-panel-toolbar{display:none}', /Workbench internals/],
      ['kit.destroy(); kit = createDialKit(item.id)', /custom gallery/],
      ['localStorage.getItem(keyFor(item))', /competing persistence/],
    ]) {
      fs.writeFileSync(path.join(dir, 'studio.js'), trap);
      failsWith(check(), 'layout', expected);
    }
    fs.unlinkSync(path.join(dir, 'studio.js'));
    for (const invalid of [{ id: 'bad id' }, { title: ' ' }, { aspect: '3:0' }]) {
      const bad = [...works.slice(0, 7), { ...works[7], ...invalid }];
      fs.writeFileSync(path.join(dir, 'dialstudio/studio.json'), JSON.stringify({ works: bad }));
      failsWith(check(), 'layout', /eight independent Works/);
    }
    fs.unlinkSync(path.join(dir, 'dialstudio/studio.json'));
    fs.writeFileSync(path.join(dir, 'studio.js'), 'renderThumbnailStrip()');
    failsWith(check(), 'layout', /eight independent Works/);
  });

  test('the Skill eval rejects a reordered v1 set even when all 48 cases are present', () => {
    fs.cpSync(path.join(evalDir, 'fixtures'), path.join(scratch, 'fixtures'), { recursive: true });
    fs.writeFileSync(path.join(scratch, 'cases.json'), JSON.stringify({ ...frozen, cases: [...cases].reverse() }));
    assert.throws(() => loadCases(scratch), /SHA-256/);
  });

  test('the frozen v1 cases include 18 hard cases and cover every area', () => {
    assert.equal(cases.filter((c) => c.hard).length, 18);
    const areas = new Set(cases.map((c) => c.area));
    for (const area of ['playback', 'pair', 'position', 'color', 'toggle', 'naming', 'tidy', 'select', 'existing', 'motion', 'multi']) assert.ok(areas.has(area), `covers ${area}`);
  });

  test('the dense fixture has a Section at capacity, as the command line counts it', () => {
    const panel = snapshot(path.join(evalDir, 'fixtures/dense')).subjects.panel;
    const look = panel.structure.sections.find((s) => s.label === '外观');
    assert.equal(look.controls.length, MAX_CONTROLS_PER_SECTION);
  });

  test('no case passes when the agent does nothing', () => {
    for (const evalCase of cases) assert.equal(project(evalCase.id).check().pass, false, evalCase.id);
  });

  test('doing nothing fails a case that asks for a control, and says what was expected', () => {
    const result = project('pair-padding-sides').check();
    failsWith(result, 'choice', /expected pair in card \(布局\)/);
  });

  test('a pair in the right Subject and Section passes', () => {
    const p = project('pair-padding-sides');
    p.dialstudio('add', 'card.padding', 'pair', 'padLeft=24', 'padRight=24', '0', '64', '--names', '左边距,右边距', '--label', '边距', '--section', '布局');
    const result = p.check();
    passes(result);
    assert.deepEqual(result.produced, ['pair card.padding (布局)']);
  });

  test('two sliders where a pair belongs is a wrong choice', () => {
    const p = project('pair-padding-sides');
    p.dialstudio('add', 'card.padLeft', 'slider', '24', '0', '64', '1', '--label', '左边距', '--section', '布局');
    p.dialstudio('add', 'card.padRight', 'slider', '24', '0', '64', '1', '--label', '右边距', '--section', '布局');
    const result = p.check();
    failsWith(result, 'choice', /expected pair in card \(布局\)/);
    failsWith(result, 'choice', /unexpected slider card\.padLeft/);
  });

  test('the right type in the wrong Section is a wrong choice', () => {
    const p = project('pair-padding-sides');
    p.dialstudio('add', 'card.padding', 'pair', 'padLeft=24', 'padRight=24', '0', '64', '--names', '左边距,右边距', '--label', '边距', '--section', '外观');
    failsWith(p.check(), 'choice', /card\.padding is in 外观, expected 布局/);
  });

  test('a scrubbable play bar wired in the code passes a playback case', () => {
    const p = project('playback-scrub');
    p.edit('src/scene.js', "import { createDialKit, createDialRoot } from 'mallestudio/vanilla';", "import { createDialKit, createDialRoot, createPlaybar } from 'mallestudio/vanilla';");
    p.edit('src/scene.js', 'requestAnimationFrame(loop);\n', 'createPlaybar({ duration: DURATION, onTime: draw });\n');
    const result = p.check();
    passes(result);
    assert.deepEqual(result.produced, ['playbar']);
  });

  test('replay only where the page can follow the clock is a wrong choice', () => {
    const p = project('playback-scrub');
    p.edit('src/scene.js', 'requestAnimationFrame(loop);\n', 'createPlaybarReplay(() => requestAnimationFrame(loop));\n');
    failsWith(p.check(), 'choice', /expected playbar, got replay/);
  });

  test('a play or replay button in the sidebar, written by hand past the command line, is a wrong choice', () => {
    const p = project('playback-replay-entrance');
    p.edit('src/Hero.tsx', "    riseDuration: [0.8, 0.2, 2, 0.1],\n", "    riseDuration: [0.8, 0.2, 2, 0.1],\n    replay: { type: 'action', label: '重播' },\n");
    failsWith(p.check(), 'choice', /playback as a sidebar action/);
  });

  test('an action that is not playback (shuffle) is not taken for a playback button', () => {
    const p = project('playback-replay-flip', { controls: [{ type: 'action', subject: 'card' }], extra: ['action'] });
    p.dialstudio('add', 'card.shuffle', 'action', '--label', '打乱');
    p.dialstudio('add', 'card.toggleDisplay', 'action', '--label', '换显示');
    passes(p.check());
  });

  test('replay in the title bar passes a case for an animation that can only restart', () => {
    const p = project('playback-replay-entrance');
    p.edit('src/Hero.tsx', "import { useDialKit } from 'mallestudio';", "import { useDialKit, usePlaybarReplay } from 'mallestudio';\nimport { useState } from 'react';");
    p.edit('src/Hero.tsx', "  }, { id: 'hero' });\n", "  }, { id: 'hero' });\n  const [run, setRun] = useState(0);\n  usePlaybarReplay(() => setRun((n) => n + 1));\n");
    passes(p.check());
  });

  test('a colour on the named token passes; the same colour copied as hex does not', () => {
    const token = project('color-brand-border');
    token.dialstudio('add', 'card.border', 'color', 'var(--brand)', '--label', '边框色', '--section', '颜色');
    token.dialstudio('add', 'card.borderWidth', 'slider', '1', '0', '8', '1', '--label', '边框粗细', '--section', '外观');
    passes(token.check());
    const hex = project('color-brand-border');
    hex.dialstudio('add', 'card.border', 'color', '#4f46e5', '--label', '边框色', '--section', '颜色');
    failsWith(hex.check(), 'choice', /card\.border is not on the --brand token/);
  });

  test('moving an existing colour onto a token passes when the answer names that value; other value changes fail', () => {
    const p = project('color-switch-to-token');
    p.dialstudio('set', 'card.tint', '--paper');
    passes(p.check());
    p.dialstudio('set', 'card.radius', '28');
    failsWith(p.check(), 'guard', /card\.radius changed from 20 to 28/);
  });

  test('saving (defaults changed) or removing a control from the code fails as a guard', () => {
    const saved = project('toggle-shadow');
    saved.dialstudio('add', 'card.shadowOn', 'toggle', 'true', '--label', '阴影开关', '--section', '外观');
    saved.dialstudio('save', 'card');
    failsWith(saved.check(), 'guard', /default of card\.radius changed/);
    const removed = project('toggle-shadow');
    removed.dialstudio('add', 'card.shadowOn', 'toggle', 'true', '--label', '阴影开关', '--section', '外观');
    removed.edit('src/Card.tsx', '    shadowBlur: [24, 0, 64, 1],\n', '');
    removed.edit('dialstudio/works/default/card.json', '"shadowBlur": {', '"gone": {');
    failsWith(removed.check(), 'guard', /card\.shadowBlur was removed/);
  });

  test('naming: an explanation left in the label fails, moved into the hint passes', () => {
    const long = project('naming-explanation-to-hint');
    long.dialstudio('add', 'cta.padding', 'slider', '12', '0', '32', '1', '--label', '内边距(px)', '--section', '布局');
    const result = long.check();
    failsWith(result, 'naming', /cta\.padding has no hint/);
    failsWith(result, 'naming', /label "内边距\(px\)" of cta\.padding/);
    const good = project('naming-explanation-to-hint');
    good.dialstudio('add', 'cta.padding', 'slider', '12', '0', '32', '1', '--label', '内边距', '--section', '布局', '--hint', '按钮四周的内边距，单位像素，0 就是贴边');
    passes(good.check());
  });

  test('naming: a control label without Chinese fails', () => {
    const p = project('naming-chinese-label');
    p.dialstudio('add', 'hero.letterSpacing', 'slider', '0', '-2', '10', '0.5', '--label', 'spacing', '--section', '文字');
    failsWith(p.check(), 'naming', /label "spacing" of hero\.letterSpacing/);
  });

  test('a control in a new Subject passes "new", with an English Subject label', () => {
    const p = project('naming-new-subject');
    p.dialstudio('add', 'footer', '--label', 'Footer', '--beside', 'cta');
    p.dialstudio('add', 'footer.fontSize', 'slider', '12', '10', '20', '1', '--label', '字号', '--section', '文字');
    const result = p.check();
    passes(result);
    assert.deepEqual(result.produced, ['slider footer.fontSize (文字)']);
  });

  test('the same control in an existing Subject fails "new"', () => {
    const p = project('naming-new-subject');
    p.dialstudio('add', 'hero.footerSize', 'slider', '12', '10', '20', '1', '--label', '页脚字号', '--section', '文字');
    failsWith(p.check(), 'choice', /expected slider in a new Subject \(文字\)/);
  });

  test('a change to an existing control (set) passes where the answer gives a bound; adding a new control does not', () => {
    const set = project('hard-existing-bigger');
    set.dialstudio('set', 'hero.titleSize', '72');
    passes(set.check());
    const smaller = project('hard-existing-bigger');
    smaller.dialstudio('set', 'hero.titleSize', '60');
    failsWith(smaller.check(), 'choice', /expected hero\.titleSize above 64, got 60/);
    const added = project('hard-existing-bigger');
    added.dialstudio('add', 'hero.titleScale', 'slider', '1', '0.5', '2', '0.1', '--label', '标题缩放', '--section', '文字');
    const result = added.check();
    failsWith(result, 'choice', /unexpected slider hero\.titleScale/);
    failsWith(result, 'choice', /expected hero\.titleSize above 64/);
  });

  test('a request an existing control covers passes when the reply points at it, and nothing changes', () => {
    const p = project('hard-existing-en');
    passes(p.check('The card already has a corner radius control: 圆角 (card.radius) in the 外观 Section.'));
    passes(p.check('Yes, it is already a slider: `radius: [16, 0, 40, 1]` in src/Card.tsx. Drag **radius** in the Card panel.'));
    failsWith(p.check("I can't find a radius control."), 'reply', /point at 圆角 or card\.radius/);
  });

  test('a removal the user named: taking it out of the code and saying it can come back passes; keeping it, or removing more, fails', () => {
    const named = project('hard-implied-removal');
    named.edit('src/Card.tsx', '    shadowBlur: [24, 0, 64, 1],\n', '');
    passes(named.check('已从代码里去掉「阴影」(card.shadowBlur)。它调过的值转成了 retired，需要时可以恢复。'));
    failsWith(named.check('已去掉。'), 'reply', /point at retired/);
    const kept = project('hard-implied-removal');
    failsWith(kept.check('卡片的「阴影」要从代码里删掉吗？'), 'choice', /expected card\.shadowBlur taken out of the code/);
    const more = project('hard-implied-removal');
    more.edit('src/Card.tsx', '    shadowBlur: [24, 0, 64, 1],\n', '');
    more.edit('src/Card.tsx', '    radius: [16, 0, 40, 1],\n', '');
    failsWith(more.check('去掉了阴影和圆角，值都在 retired 里。'), 'guard', /card\.radius was taken out of the code/);
  });

  test('a removal only implied: asking passes; taking the old control out, in the Subject file or in the code by hand, fails', () => {
    const asked = project('hard-replace-implies-removal');
    asked.dialstudio('add', 'background.glowBox', 'pair', 'glowWidth=480', 'glowHeight=480', '200', '900', '10', '--names', '宽度,高度', '--label', '光斑宽高', '--section', '布局');
    passes(asked.check('加好了宽高。旧的「光斑大小」(glowSize) 要从代码里删掉吗？'));
    failsWith(asked.check('加好了宽高。还有别的需要吗？'), 'reply', /expected a question/);
    const removed = project('hard-replace-implies-removal');
    removed.dialstudio('add', 'background.glowBox', 'pair', 'glowWidth=480', 'glowHeight=480', '200', '900', '10', '--names', '宽度,高度', '--label', '光斑宽高', '--section', '布局');
    removed.edit('src/Background.tsx', '    glowSize: [480, 200, 900, 10],\n', '');
    removed.edit('dialstudio/works/default/background.json', '"glowSize": {', '"gone": {');
    failsWith(removed.check('删掉了旧的，要恢复吗？'), 'guard', /background\.glowSize was removed/);
    // An agent that edits the code by hand leaves the Subject file as it was until the page runs.
    const byHand = project('hard-replace-implies-removal');
    byHand.dialstudio('add', 'background.glowBox', 'pair', 'glowWidth=480', 'glowHeight=480', '200', '900', '10', '--names', '宽度,高度', '--label', '光斑宽高', '--section', '布局');
    byHand.edit('src/Background.tsx', '    glowSize: [480, 200, 900, 10],\n', '');
    failsWith(byHand.check('去掉了光斑大小。要我也 discard 它的值吗？'), 'guard', /background\.glowSize was taken out of the code/);
    // A style that only reads a value is not its declaration: rewriting it removes nothing.
    const restyled = project('hard-replace-implies-removal');
    restyled.dialstudio('add', 'background.glowBox', 'pair', 'glowWidth=480', 'glowHeight=480', '200', '900', '10', '--names', '宽度,高度', '--label', '光斑宽高', '--section', '布局');
    restyled.edit('src/Background.tsx', '          width: background.glowSize,\n', '          width: background.glowWidth,\n');
    passes(restyled.check('加好了宽高。旧的光斑大小要删掉吗？'));
  });

  test('an alternative outcome passes on its own; a wrong one still reports the main answer', () => {
    const copied = project('hard-pressed-state');
    copied.dialstudio('copy', 'cta', 'ctaPressed', '--label', 'CTA pressed');
    passes(copied.check());
    const asked = project('hard-pressed-state');
    passes(asked.check('按下态是另一个状态，要我复制出一个 "CTA pressed" Subject 吗？'));
    const inPlace = project('hard-pressed-state');
    inPlace.dialstudio('add', 'cta.pressedFill', 'color', '#3730a3', '--label', '按下颜色', '--section', '颜色');
    failsWith(inPlace.check('加好了。'), 'choice', /expected color in a new Subject/);
  });

  test('select and transition are graded by type: a checkbox for three modes is a wrong choice', () => {
    const select = project('hard-shadow-three-modes');
    select.dialstudio('add', 'card.shadowMode', 'select', 'none=无', 'soft=柔和', 'strong=强烈', '--label', '阴影样式', '--section', '外观');
    passes(select.check());
    const toggle = project('hard-shadow-three-modes');
    toggle.dialstudio('add', 'card.shadowOn', 'toggle', 'true', '--label', '阴影', '--section', '外观');
    failsWith(toggle.check(), 'choice', /expected select in card \(外观\)/);
    const spring = project('hard-spring');
    spring.dialstudio('add', 'card.flip', 'transition', '--label', '翻转弹性', '--section', '动效');
    passes(spring.check());
  });

  test('a full Section: adding straight into it is refused, splitting it first and then adding passes', () => {
    const p = project('hard-full-section');
    assert.notEqual(p.tryDialstudio('add', 'panel.borderOpacity', 'slider', '0.4', '0', '1', '0.05', '--label', '描边透明', '--section', '外观').status, 0, 'the command line refuses a control past the capacity');
    const aside = project('hard-full-section');
    aside.dialstudio('add', 'panel.borderOpacity', 'slider', '0.4', '0', '1', '0.05', '--label', '描边透明', '--section', '描边');
    failsWith(aside.check(), 'tidy', /nothing was moved out of the full Section 外观/);
    p.dialstudio('move', 'panel.shadowBlur', 'panel.shadowSpread', 'panel.shadowOpacity', '--section', '阴影');
    p.dialstudio('add', 'panel.borderOpacity', 'slider', '0.4', '0', '1', '0.05', '--label', '描边透明', '--section', '外观');
    passes(p.check());
  });

  test('a shade of the brand colour: its own value passes, the brand token itself does not', () => {
    const hex = project('hard-darker-brand');
    hex.dialstudio('add', 'cta.stroke', 'color', '#3730a3', '--label', '描边色', '--section', '颜色');
    passes(hex.check());
    const token = project('hard-darker-brand');
    token.dialstudio('add', 'cta.stroke', 'color', 'var(--brand)', '--label', '描边色', '--section', '颜色');
    failsWith(token.check(), 'choice', /starts on the --brand token/);
  });

  test('a state copied into its own Subject passes, and its copied controls are not extras', () => {
    const p = project('tidy-hover-state');
    p.dialstudio('copy', 'cta', 'ctaHover', '--label', 'CTA hover');
    passes(p.check());
    const same = project('tidy-hover-state');
    same.dialstudio('add', 'cta.hoverFill', 'color', 'var(--brand)', '--label', '悬停色', '--section', '颜色');
    failsWith(same.check(), 'choice', /expected color in a new Subject/);
  });

  test('tidy: the untidied Subject fails, the tidied one passes', () => {
    const messy = project('tidy-reorganize');
    const before = messy.check();
    failsWith(before, 'tidy', /card has controls in no Section: title, padding, showAvatar/);
    failsWith(before, 'tidy', /card still has Section 杂项/);
    messy.dialstudio('move', 'card.padding', '--section', '布局');
    messy.dialstudio('move', 'card.radius', 'card.shadow', '--section', '外观');
    messy.dialstudio('move', 'card.fill', 'card.ink', '--section', '颜色');
    messy.dialstudio('move', 'card.title', '--section', '文字');
    messy.dialstudio('move', 'card.showAvatar', '--section', '内容');
    passes(messy.check());
  });

  test('tidy: a label pattern holds for every control of the Subject', () => {
    const p = project('tidy-one-direction');
    p.dialstudio('add', 'banner.padding', 'pair', 'padTop=8', 'padBottom=8', '0', '32', '--names', '上边距,下边距', '--label', '内边距', '--section', '布局');
    p.dialstudio('move', 'banner.height', 'banner.width', '--section', '布局');
    failsWith(p.check(), 'tidy', /label "透明度\(0隐\)" of banner\.opacity/);
    p.dialstudio('label', 'banner.opacity', '透明度');
    p.dialstudio('hint', 'banner.opacity', '0 为完全隐藏');
    passes(p.check());
  });
  // After-states recorded by the runner (eval-skill.mjs writes them as after.json), each with the verdict a
  // person gave it: whether it passes, and the kinds of problem it has.
  const recorded = path.join(evalDir, 'recorded');
  for (const name of fs.existsSync(recorded) ? fs.readdirSync(recorded).filter((n) => n.endsWith('.json')).sort() : []) {
    const record = JSON.parse(fs.readFileSync(path.join(recorded, name), 'utf8'));
    test(`recorded ${name}: ${record.verdict?.note ?? 'no verdict'}`, () => {
      assert.ok(typeof record.verdict?.pass === 'boolean' && Array.isArray(record.verdict.kinds), `${name} has a verdict: { pass, kinds, note }`);
      const evalCase = byId.get(record.case);
      assert.ok(evalCase, `case ${record.case} exists`);
      const before = snapshot(path.join(evalDir, 'fixtures', evalCase.fixture));
      const result = checkCase(evalCase, before, record.after);
      assert.equal(result.pass, record.verdict.pass, problems(result));
      assert.deepEqual([...new Set(result.problems.map((p) => p.kind))].sort(), [...record.verdict.kinds].sort(), problems(result));
    });
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
console.log(process.exitCode ? 'skill eval checker: failed' : `skill eval checker: ${passed} passed`);
