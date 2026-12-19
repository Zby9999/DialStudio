// Exercise the same offline speed benchmark as npm run benchmark:speed, once per task.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { snapshot } from './lib/skill-eval.mjs';
import { tasks } from './lib/speed-tasks.mjs';

const report = JSON.parse(execFileSync(process.execPath, ['scripts/benchmark-speed.mjs', '--json', '--runs', '1'], {
  cwd: new URL('..', import.meta.url), encoding: 'utf8',
}));
const width = report.tasks.find(task => task.id === 'card-width');
assert.equal(width.fixture, 'landing');
assert.equal(width.category, 'change');
const studio = width.mallestudio;
assert.deepEqual(studio.trace.map(call => call.request), [{ tool: 'mallestudio', args: ['set', 'card.width', '400'] }]);
assert.equal(studio.trace[0].response, 'card.width 360 → 400\n');
assert.equal(studio.calls, 1);
assert.ok(studio.ms > 0);
assert.equal(report.encoding, 'o200k_base');
assert.equal(studio.tokens, 25); // 17 for the compact JSON request, 8 for the raw reply.

for (const version of ['2.2.1', '2.3.0']) {
  const baseline = width[version];
  assert.equal(baseline.calls, 2);
  assert.ok(baseline.tokens > 0 && baseline.ms > 0);
  assert.match(baseline.trace[0].response, /"宽度": \[360,240,560,1\]/);
  assert.ok(baseline.trace[1].request.edits.some(([, to]) => to.includes('400')));
  assert.equal(baseline.panel.values['布局.宽度'], 400);
  assert.equal(baseline.panel.values['外观.圆角'], 20);
  const focused = width[version + '-declaration'];
  assert.equal(focused.trace[0].request.subject, 'card');
  assert.ok(focused.trace[0].response.startsWith('const card = '));
  assert.ok(baseline.trace[0].response.includes(focused.trace[0].response));
  assert.ok(focused.tokens < baseline.tokens, 'asking for only the declaration can cut token use');
}

const changes = report.tasks.filter(task => task.category === 'change');
assert.equal(changes.length, 10);
const radius = changes.find(task => task.id === 'cta-radius');
const [change] = radius.mallestudio.trace;
assert.equal(radius.mallestudio.calls, 1);
assert.deepEqual(change.request.args, ['set', 'cta:圆角', '14']);
assert.equal(change.response, 'cta.radius 8 → 14\n');
assert.ok(changes.some(task => task.fixture === 'scene' && task['2.2.1'].trace[0].request.file === 'src/scene.js'));
assert.ok(changes.some(task => task.mallestudio.trace.at(-1).response.includes('var(--accent)')));

const adds = report.tasks.filter(task => task.category === 'add');
assert.equal(adds.length, 10);
for (const task of adds) {
  assert.deepEqual(task.mallestudio.trace.map(call => call.request.args?.[0] ?? call.request.tool), ['list', 'add', 'edit']);
  assert.equal(task.mallestudio.trace[0].request.args[1], '--brief');
  assert.match(task.mallestudio.trace[0].response, /section "/);
}
const color = adds.find(task => task.id === 'particle-color');
assert.equal(color.fixture, 'scene');
assert.ok(color.mallestudio.trace.some(call => call.response.includes('added particles.color color')));
for (const runtime of ['mallestudio', '2.2.1', '2.3.0']) {
  const wire = color[runtime].trace.at(-1).request;
  assert.equal(wire.file, 'src/scene.js');
  assert.ok(wire.edits.some(([from, to]) => from.includes('ctx.fillStyle') && to.includes('ctx.fillStyle = p')));
}

const organization = report.tasks.filter(task => task.category === 'organize');
assert.equal(organization.length, 10);
// The Dialstudio check alone must reject a valid but unrelated operation.
const before = snapshot(fileURLToPath(new URL('../eval/skill/fixtures/landing', import.meta.url)));
const wrong = structuredClone(before);
wrong.subjects.hero.structure.sections[0].collapsed = true;
assert.throws(() => tasks.find(task => task.id === 'motion-first').check(before, wrong), assert.AssertionError);
for (const id of ['rename-section', 'shorten-label', 'particle-radius', 'collapse-appearance']) {
  const row = organization.find(task => task.id === id);
  for (const version of ['2.2.1', '2.3.0']) {
    assert.deepEqual(row[version].trace.map(call => call.request.tool), ['edit'], `${row.id} has an exact edit and needs no read`);
  }
}
assert.equal(report.tasks.length, 30);
const { individual, batch } = report.tidyBatch;
assert.equal(individual.calls, 13);
assert.equal(batch.calls, 1);
const ticket = batch.trace[0];
assert.equal(ticket.request.args[0], 'batch');
assert.deepEqual(JSON.parse(ticket.request.args[1]), individual.trace.map(call => call.request.args));
assert.equal(ticket.response, individual.trace.map(call => call.response).join(''));
assert.ok(batch.tokens > 0 && individual.tokens > 0 && batch.ms > 0 && individual.ms > 0);
assert.equal(batch.samples.length, report.runs);
assert.equal(new Set(report.tasks.map(task => task.id)).size, 30);
const split = organization.find(task => task.id === 'split-shadow');
assert.deepEqual(split.mallestudio.trace[0].request.args,
  ['move', '--brief', 'panel.shadowBlur', 'shadowSpread', 'shadowOpacity', '--section', '阴影']);
assert.ok(organization.every(task => task.mallestudio.trace[0].response === 'ok\n'));
assert.ok(split['2.3.0'].trace[1].request.edits.some(([, to]) => to.includes('["阴影"]["阴影模糊"]')));

for (const version of ['2.2.1', '2.3.0']) {
  const shadow = split[version].panel.controls.at(-1);
  assert.equal(shadow.label, '阴影');
  assert.deepEqual(shadow.children.map(item => item.label), ['阴影模糊', '阴影扩散', '阴影浓度']);
  const particle = color[version].panel;
  assert.equal(particle.values['颜色.粒子色'], '#7dd3fc');
  assert.equal(particle.controls.at(-1).children[0].type, 'color');
}

assert.deepEqual(report.persistence, { changesVerified: 10, extraCalls: 0 });
const { native } = report.probes;
assert.deepEqual(native.trace.map(t => t.request.args?.[0] ?? t.request.tool), ['add', 'edit', 'set', 'move']);
assert.match(native.trace[0].response, /app.js:3[\s\S]*in code: hero.values.blur/);
assert.equal(native.trace[1].request.file, 'app.js');
assert.match(native.trace[2].response, /hero.blur 2 → 4/);
assert.match(native.trace[3].response, /"效果"/);
// A separate page-wide request. Never count these six changes as independent cases in the score.
const page = report.pageChange;
assert.equal(page.mallestudio.calls, 1);
assert.deepEqual(page.mallestudio.trace[0].request.args, ['set',
  'hero.titleSize', '72', 'background.glowSize', '620', 'cta.radius', '14',
  'card.width', '400', 'banner.height', '64', 'panel.shadowBlur', '24']);
for (const version of ['2.2.1', '2.3.0']) {
  const upstream = page[version];
  assert.equal(upstream.calls, 12);
  assert.equal(new Set(upstream.trace.map(call => call.request.file)).size, 6);
  assert.equal(upstream.panel.values['文字.标题字号'], 72);
  const grouped = page[`${version}-grouped`];
  assert.equal(grouped.calls, 2);
  assert.deepEqual(grouped.trace[0].request.files, upstream.trace.filter(c => c.request.tool === 'read').map(c => c.request.file));
  assert.deepEqual(grouped.trace[1].request.files,
    upstream.trace.filter(c => c.request.tool === 'edit').map(({ request: { file, edits } }) => ({ file, edits })));
  assert.deepEqual(grouped.panel, upstream.panel);
}
assert.equal(report.fullOutput.calls, 10);
assert.ok(report.fullOutput.tokens > report.summary.organize.mallestudio.tokens);
const { pair, archive, outOfRange, save } = report.probes;
assert.match(pair.trace.at(-1).response, /padRight.*locked.*padLeft/);
assert.match(archive.trace[1].response, /card.radius 20 → 26/);
assert.match(outOfRange.trace[0].response, /outside 0\.\.40/);
assert.equal(outOfRange.trace[0].code, 1);
assert.equal(save.calls, 1);
assert.deepEqual(save.trace[0].request.args, ['save', 'hero']);
assert.match(save.trace[0].response, /saved 1 value.*\n  hero.titleSize 56 → 64/);

assert.equal(report.runs, 1);
for (const task of report.tasks) {
  for (const engine of ['mallestudio', '2.2.1', '2.3.0']) {
    const run = task[engine];
    assert.equal(run.processMs?.length, run.calls, `${task.id}: each tool call has a fresh process timing`);
    assert.ok(run.processMs.every(ms => Number.isFinite(ms) && ms > 0));
    assert.ok(run.processMs.reduce((total, ms) => total + ms, 0) <= run.ms);
  }
}
for (const [category, calls] of [['add', 30], ['change', 10], ['organize', 10]]) {
  const group = report.summary[category];
  assert.equal(group.tasks, 10);
  assert.equal(group.mallestudio.calls, calls);
  for (const version of ['2.2.1', '2.3.0']) {
    const baseline = group[version];
    const expected = category === 'organize' ? 16 : 20;
    assert.equal(baseline.calls, expected);
    assert.equal(baseline.ratios.calls, expected / calls);
    const focused = report.declarationReads[category][version];
    const measured = report.tasks.filter(row => row.category === category);
    const runs = measured.map(row => row[version + '-declaration']);
    assert.equal(focused.calls, expected);
    for (const [i, run] of runs.entries()) {
      const full = measured[i][version];
      assert.deepEqual(run.trace.at(-1), full.trace.at(-1), 'the file tool applies exactly the same edits');
      assert.deepEqual(run.panel, full.panel);
    }
    for (const key of ['tokens', 'ms']) {
      assert.equal(focused[key], runs.reduce((sum, run) => sum + run[key], 0));
      assert.equal(focused.ratios[key], focused[key] / group.mallestudio[key]);
    }
    assert.ok(baseline.gaps.includes('calls'));
    for (const metric of ['tokens', 'ms']) {
      assert.ok(baseline.ratios[metric] > 0);
      assert.equal(baseline.ratios[metric], baseline[metric] / group.mallestudio[metric]);
    }
  }
}
console.log('✓ 30 matched speed tasks, both published baselines, persistence and unscored probes');
