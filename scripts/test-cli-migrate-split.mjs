// Run after npm run build. `dialstudio migrate` (issue #98) on a panel over capacity that mixes two things on screen
// (scripts/fixtures/migrate-split, generated: a robot and a ball whose folders are interleaved, lights with a top and a
// floor lamp in one 14-control folder, and 13 grain controls nothing tells apart). The plan splits by meaning, gives
// each group its reason, and leaves what it cannot place undecided ("?").
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-migrate-split-')));
let project;
const fresh = () => {
  project = path.join(scratch, `project-${Math.random().toString(36).slice(2)}`);
  fs.cpSync(path.join(root, 'scripts/fixtures/migrate-split'), project, { recursive: true });
};
const read = (file) => fs.readFileSync(path.join(project, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(project, file));
const planFile = 'dialstudio/migrate-plan.json';
const stage = () => JSON.parse(read(planFile)).panels.stage;
const hands = () => JSON.parse(read(planFile)).panels.hands;
const writeStage = (panel) => {
  const data = JSON.parse(read(planFile));
  data.panels.stage = panel;
  fs.writeFileSync(path.join(project, planFile), JSON.stringify(data, null, 2));
};
const run = (args) => {
  const result = spawnSync(process.execPath, [cli, 'migrate', ...args], { cwd: project, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
};
/** Where each control went, `subject/section`, by its key. */
const where = (panel) => Object.fromEntries(Object.values(panel.controls).map((c) => [c.key, `${c.subject}/${c.section}`]));

let passed = 0;
function test(name, body) {
  fresh();
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('a Subject over capacity is split by the thing the code applies its values to, not by order, with a reason for each', () => {
    run(['dialkit-export.json']);
    const panel = stage();
    assert.deepEqual(Object.keys(panel.subjects), ['stage', 'stageRobot', 'stageBall', 'stageLights']);
    assert.deepEqual(panel.subjects, { stage: 'Stage', stageRobot: 'Robot', stageBall: 'Ball', stageLights: 'Lights' });
    const at = where(panel);
    for (const key of ['robotX', 'robotSize']) assert.equal(at[key], 'stageRobot/机器人位置');
    for (const key of ['robotBody', 'robotEye']) assert.equal(at[key], 'stageRobot/机器人颜色');
    assert.equal(at.robotWave, 'stageRobot/机器人动作');
    // The ball's values are set on an element by its ref, and assigned to it in an effect.
    for (const key of ['ballX', 'ballHeight', 'ballBounce']) assert.ok(at[key].startsWith('stageBall/'), `${key}: ${at[key]}`);
    for (const key of ['ballFill', 'ballRim']) assert.equal(at[key], 'stageBall/球颜色');
    assert.equal(at.bgColor, 'stage/背景', 'a Section with nothing in common with another stays in the panel\'s Subject');
    assert.match(panel.groups.stageRobot, /机器人位置, 机器人颜色, 机器人动作/);
    assert.match(panel.groups.stageRobot, /<Robot>/);
    assert.match(panel.groups.stageBall, /ball/);
  });

  test('with nothing in the code to go by, Sections whose names start alike go together, named by their keys when they share one', () => {
    const result = run(['dialkit-export.json']);
    const panel = hands();
    assert.deepEqual(panel.subjects, { hands: 'Hands', handsTech: 'Tech', hands2: '' });
    const at = where(panel);
    assert.equal(at.techX, 'handsTech/机械手位置');
    assert.equal(at.steelColor, 'handsTech/机械手 · 材质');
    for (const key of ['humanX', 'skinSun', 'filmWarm']) assert.ok(at[key].startsWith('hands2/'), `${key}: ${at[key]}`);
    for (const key of ['cameraFov', 'exposure', 'background', 'fogNear']) assert.ok(at[key].startsWith('hands/'), `${key}: ${at[key]}`);
    assert.equal(panel.groups.handsTech, 'Sections 机械手位置, 机械手 · 材质: their names start with 机械手');
    assert.equal(panel.groups.hands2, 'Sections 真手位置, 真手光照, 真手 · 调色: their names start with 真手');
    assert.equal(panel.groups.hands, "Sections 镜头, 曝光, 背景色, 雾: nothing shared with another Section; they stay in the panel's Subject");
    assert.ok(result.err.includes('hands: Subject hands2 needs an English label'), 'a group with no English name is left to name: ' + result.err);
  });

  test('a Section over capacity is split by what its labels start with, and each new Section says why', () => {
    const result = run(['dialkit-export.json']);
    const panel = stage();
    const at = where(panel);
    for (let i = 1; i <= 7; i++) {
      assert.equal(at[`top${i}`], 'stageLights/顶灯');
      assert.equal(at[`floor${i}`], 'stageLights/地灯');
    }
    assert.match(panel.groups['stageLights/顶灯'], /灯光 had 14 controls.*labels start with 顶灯/);
    assert.match(panel.groups.stageLights, /<Lights>/);
    assert.ok(result.out.includes('stage 灯光: 14 controls split by meaning into "顶灯" (7), "地灯" (7)'), result.out);
  });

  test('controls nothing tells apart are undecided in the plan, listed in the report, and --write refuses', () => {
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 1, result.out + result.err);
    const panel = stage();
    for (let i = 1; i <= 13; i++) {
      assert.deepEqual(panel.controls[`颗粒.n${i}`], { subject: 'stage', key: `n${i}`, section: '?', label: `颗粒${i}` });
    }
    const paths = Array.from({ length: 13 }, (_, i) => `颗粒.n${i + 1}`).join(', ');
    assert.ok(result.err.includes(`stage: undecided ("?"): which Section of stage these 13 go in; set "section" for each in the plan: ${paths}`), result.err);
    assert.ok(result.out.includes('stage 颗粒: 13 controls, more than the 12 a Section holds, and nothing in their labels, keys or code tells them apart'), result.out);
    assert.equal(exists('dialstudio/works'), false, 'nothing written while anything is undecided');
  });

  test('no Section or Subject the plan proposes is over capacity', () => {
    run(['dialkit-export.json']);
    const counts = {};
    for (const c of Object.values(stage().controls)) {
      if (c.section === '?' || c.subject === '?') continue;
      ((counts[c.subject] ??= {})[c.section] ??= 0);
      counts[c.subject][c.section]++;
    }
    for (const [subject, sections] of Object.entries(counts)) {
      assert.ok(Object.keys(sections).length <= 8, `${subject}: ${Object.keys(sections).length} Sections`);
      for (const [section, n] of Object.entries(sections)) assert.ok(n <= 12, `${subject}/${section}: ${n} controls`);
    }
  });

  test('a plan edited by hand is what --write follows', () => {
    run(['dialkit-export.json']);
    const panel = stage();
    // Decide the grain: two Sections of its own Subject. And move the ball's rim to the robot, against the proposal.
    panel.subjects.stageGrain = 'Grain';
    for (let i = 1; i <= 13; i++) Object.assign(panel.controls[`颗粒.n${i}`], { subject: 'stageGrain', section: i <= 7 ? '粗颗粒' : '细颗粒' });
    panel.controls['球颜色.ballRim'].subject = 'stageRobot';
    writeStage(panel);
    const data = JSON.parse(read(planFile));
    data.panels.hands.subjects.hands2 = 'Human hand';
    fs.writeFileSync(path.join(project, planFile), JSON.stringify(data, null, 2));
    const result = run(['dialkit-export.json', '--write']);
    assert.equal(result.code, 0, result.out + result.err);
    const subject = (key) => JSON.parse(read(`dialstudio/works/default/${key}.json`));
    assert.deepEqual(subject('stageGrain').structure.sections.map((s) => [s.label, s.controls.length]), [['粗颗粒', 7], ['细颗粒', 6]]);
    assert.deepEqual(subject('stageRobot').structure.sections.map((s) => s.label), ['机器人位置', '机器人颜色', '球颜色', '机器人动作']);
    assert.deepEqual(subject('stageRobot').structure.sections[2].controls, ['ballRim']);
    assert.deepEqual(subject('stageLights').structure.sections.map((s) => [s.label, s.controls.length]), [['顶灯', 7], ['地灯', 7]]);
    assert.deepEqual(subject('stage').structure.sections, [{ label: '背景', controls: ['bgColor'] }]);
    assert.equal(stage().controls['球颜色.ballRim'].subject, 'stageRobot', 'the edit stays in the plan');
    assert.equal(subject('hands2').declared.label, 'Human hand');
  });

  console.log(`${passed} migrate split tests passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
