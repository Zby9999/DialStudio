// Run after npm run build. Label limits, the first of two layers (Ticket #11): every command that writes a label
// (add, label, move --section, section --rename, copy, a new Subject, a select's option labels) refuses one wider
// than its limit, saying the limit, the label's width and, where the thing has a hint, the --hint to put the
// explanation in. Width is by how the label renders, not by its count of characters: a CJK character or full-width
// punctuation mark counts 1, a Latin letter about half. Works on a copy of scripts/fixtures/cli-organize; a refused
// command changes nothing.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-label-limits-')));
const project = path.join(scratch, 'project');
fs.cpSync(path.join(root, 'scripts/fixtures/cli-organize'), project, { recursive: true });

function run(args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}
function ok(args) {
  const result = run(args);
  assert.equal(result.code, 0, `mallestudio ${args.join(' ')} exits 0 (stderr: ${result.err})`);
  return result.out;
}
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
function fails(args, message) {
  const before = snapshot();
  const result = run(args);
  assert.equal(result.code, 1, `mallestudio ${args.join(' ')} exits 1 (stdout: ${result.out}, stderr: ${result.err})`);
  assert.equal(result.err, `error: ${message}\n`, `mallestudio ${args.join(' ')} says why`);
  assert.deepEqual(snapshot(), before, `mallestudio ${args.join(' ')} leaves every file as it was`);
}

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('label: a control label wider than 7 CJK characters is refused, with its width and the hint to move the explanation into', () => {
    fails(['label', 'hero.gap', '静止时的上下角度（度，正数从上往下看）'],
      'hero.gap: the label "静止时的上下角度（度，正数从上往下看）" is 19 wide, over the 7 a control label may be (a CJK character counts 1); shorten it and put the explanation in the hint: mallestudio hint hero.gap "静止时的上下角度（度，正数从上往下看）"');
    assert.equal(ok(['label', 'hero.gap', '上下角度']), 'hero.gap "间距" → "上下角度"\n');
  });

  test('width is by how the label renders: CJK and full-width punctuation count 1, Latin letters about half, so mixed and English labels are measured, not counted', () => {
    // 12 characters, but 9.6 wide: "Hero " is about 2.6.
    fails(['label', 'hero.gap', 'Hero 标题的字体大小'],
      'hero.gap: the label "Hero 标题的字体大小" is 9.6 wide, over the 7 a control label may be (a CJK character counts 1); shorten it and put the explanation in the hint: mallestudio hint hero.gap "Hero 标题的字体大小"');
    // 22 characters of English, 11.1 wide.
    fails(['label', 'hero.gap', 'Background blur radius'],
      'hero.gap: the label "Background blur radius" is 11.1 wide, over the 7 a control label may be (a CJK character counts 1); shorten it and put the explanation in the hint: mallestudio hint hero.gap "Background blur radius"');
    // Full-width brackets and comma are as wide as a CJK character, but the second of two in a row takes half:
    // 10 characters, 9.5 wide.
    fails(['label', 'hero.gap', '旋转角度（度），正数'],
      'hero.gap: the label "旋转角度（度），正数" is 9.5 wide, over the 7 a control label may be (a CJK character counts 1); shorten it and put the explanation in the hint: mallestudio hint hero.gap "旋转角度（度），正数"');
    // Within the limit, though longer in characters than some refused above.
    for (const fits of ['Blur radius', '字号（px）', '角度（度），正', 'Hero 标题大小', '七个汉字的宽度']) ok(['label', 'hero.gap', fits]);
  });

  test('add: a control, a button, a Section and option labels over their limits are refused before anything is written', () => {
    fails(['add', 'hero.angle', 'slider', '0', '0', '90', '--label', '静止时的上下角度（度）'],
      'hero.angle: the label "静止时的上下角度（度）" is 11 wide, over the 7 a control label may be (a CJK character counts 1); shorten it and put the explanation in the hint: --label <short label> --hint "静止时的上下角度（度）"');
    // An action's label is a button's: one line of a button the width of the panel, 20.
    fails(['add', 'hero.shuffle', 'action', '--label', '重新打乱所有方块的颜色并且按照新的顺序重新排列'],
      'hero.shuffle: the label "重新打乱所有方块的颜色并且按照新的顺序重新排列" is 23 wide, over the 20 a button label may be (a CJK character counts 1); shorten it and put the explanation in the hint: --label <short label> --hint "重新打乱所有方块的颜色并且按照新的顺序重新排列"');
    fails(['add', 'hero.angle', 'slider', '0', '0', '90', '--label', '角度', '--section', '标题文字在窄屏和宽屏两种情况下各自的排版和间距设置'],
      'hero.angle: the label "标题文字在窄屏和宽屏两种情况下各自的排版和间距设置" is 25 wide, over the 22 a Section label may be (a CJK character counts 1); shorten it');
    fails(['add', 'hero.shape', 'select', 'a=圆形', 'b=带圆角的长方形卡片默认样式', '--label', '形状'],
      'hero.shape: the label "带圆角的长方形卡片默认样式" is 13 wide, over the 12 an option label may be (a CJK character counts 1); shorten it');
    ok(['add', 'hero.shuffle', 'action', '--label', '打乱', '--no-code']);
  });

  test('a Subject label is English only (#64): a new Subject, a copy and a Subject relabel refuse any other character, with an English example, and write nothing', () => {
    const notEnglish = (where, label, example) => `${where}: the label ${JSON.stringify(label)} is not English, and a Subject label is English only (letters, digits, spaces and ASCII punctuation); write it in English, for example ${JSON.stringify(example)}`;
    // The example is the key in words.
    fails(['add', 'footer', '--label', '页脚', '--beside', 'hero'], notEnglish('footer', '页脚', 'Footer'));
    fails(['copy', 'hero', 'heroHover', '--label', '主视觉悬停'], notEnglish('heroHover', '主视觉悬停', 'Hero hover'));
    fails(['label', 'hero', '主视觉'], notEnglish('hero', '主视觉', 'Hero'));
    // One character is enough: mixed, full-width punctuation, kana, an accented letter.
    fails(['add', 'footer', '--label', 'Footer 底部', '--beside', 'hero'], notEnglish('footer', 'Footer 底部', 'Footer'));
    fails(['add', 'footer', '--label', 'Footer（v2）', '--beside', 'hero'], notEnglish('footer', 'Footer（v2）', 'Footer'));
    fails(['add', 'footer', '--label', 'フッター', '--beside', 'hero'], notEnglish('footer', 'フッター', 'Footer'));
    fails(['copy', 'hero', 'heroHover', '--label', 'Café'], notEnglish('heroHover', 'Café', 'Hero hover'));
    // Printable ASCII is English: letters, digits, spaces, "-", "_", "&" and the other punctuation on the keyboard.
    assert.match(ok(['add', 'footer', '--label', 'Links & co.', '--beside', 'hero']), /^added Subject footer "Links & co\." /);
    assert.match(ok(['copy', 'hero', 'heroHover', '--label', 'Hover_2']), /^copied hero to heroHover "Hover_2" /);
    // Controls, Sections and options keep Chinese labels.
    ok(['label', 'hero.gap', '间距']);
    ok(['move', 'hero.size', '--section', '排版']);
    ok(['add', 'hero.shape', 'select', 'a=圆形', 'b=方形', '--label', '形状', '--no-code']);
  });

  test('a new Subject, a copy, a move into a new Section and a Section rename are held to the same limits', () => {
    // An English Subject label still has its width: about 35 letters.
    fails(['add', 'banner', '--label', 'Footer with copyright notice and the links', '--beside', 'hero'],
      'banner: the label "Footer with copyright notice and the links" is 19.8 wide, over the 18 a Subject label may be (a CJK character counts 1); shorten it');
    fails(['copy', 'hero', 'heroActive', '--label', 'Hero while the pointer hovers over the card'],
      'heroActive: the label "Hero while the pointer hovers over the card" is 20.7 wide, over the 18 a Subject label may be (a CJK character counts 1); shorten it');
    fails(['move', 'hero.size', '--section', '标题文字在窄屏和宽屏两种情况下各自的排版和间距设置'],
      'hero.size: the label "标题文字在窄屏和宽屏两种情况下各自的排版和间距设置" is 25 wide, over the 22 a Section label may be (a CJK character counts 1); shorten it');
    fails(['section', 'hero', '布局', '--rename', '标题文字在窄屏和宽屏两种情况下各自的排版和间距设置'],
      'hero section "布局": the label "标题文字在窄屏和宽屏两种情况下各自的排版和间距设置" is 25 wide, over the 22 a Section label may be (a CJK character counts 1); shorten it');
  });

  console.log(`label limits on the command line: ${passed} passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
