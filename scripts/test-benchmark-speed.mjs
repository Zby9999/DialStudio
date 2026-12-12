// Exercise the same offline speed benchmark as npm run benchmark:speed, once per task.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const report = JSON.parse(execFileSync(process.execPath, ['scripts/benchmark-speed.mjs', '--json', '--runs', '1'], {
  cwd: new URL('..', import.meta.url), encoding: 'utf8',
}));
const width = report.tasks.find(task => task.id === 'card-width');
assert.equal(width.fixture, 'landing');
assert.equal(width.category, 'change');
const studio = width.dialstudio;
assert.deepEqual(studio.trace.map(call => call.request), [{ tool: 'dialstudio', args: ['set', 'card.width', '400'] }]);
assert.equal(studio.trace[0].response, 'card.width 360 → 400\n');
assert.equal(studio.calls, 1);
assert.ok(studio.ms > 0);
assert.equal(report.encoding, 'o200k_base');
assert.equal(studio.tokens, 24); // 16 for the compact JSON request, 8 for the raw reply.

for (const version of ['2.2.1', '2.3.0']) {
  const baseline = width[version];
  assert.equal(baseline.calls, 2);
  assert.ok(baseline.tokens > 0 && baseline.ms > 0);
  assert.match(baseline.trace[0].response, /"宽度": \[360,240,560,1\]/);
  assert.ok(baseline.trace[1].request.edits.some(([, to]) => to.includes('400')));
  assert.equal(baseline.panel.values['布局.宽度'], 400);
  assert.equal(baseline.panel.values['外观.圆角'], 20);
}

const changes = report.tasks.filter(task => task.category === 'change');
assert.equal(changes.length, 10);
const radius = changes.find(task => task.id === 'cta-radius');
const [lookup, change] = radius.dialstudio.trace;
assert.deepEqual(lookup.request.args, ['list', '圆角']);
assert.match(lookup.response, /card/);
assert.match(lookup.response, /cta/);
assert.equal(change.response, 'cta.radius 8 → 14\n');
assert.ok(changes.some(task => task.fixture === 'scene' && task['2.2.1'].trace[0].request.file === 'src/scene.js'));
assert.ok(changes.some(task => task.dialstudio.trace.at(-1).response.includes('var(--accent)')));

const adds = report.tasks.filter(task => task.category === 'add');
assert.equal(adds.length, 10);
const color = adds.find(task => task.id === 'particle-color');
assert.equal(color.fixture, 'scene');
assert.ok(color.dialstudio.trace.some(call => call.response.includes('added particles.color color')));
for (const runtime of ['dialstudio', '2.2.1', '2.3.0']) {
  const wire = color[runtime].trace.at(-1).request;
  assert.equal(wire.file, 'src/scene.js');
  assert.ok(wire.edits.some(([from, to]) => from.includes('ctx.fillStyle') && to.includes('ctx.fillStyle = p')));
}

const organization = report.tasks.filter(task => task.category === 'organize');
assert.equal(organization.length, 10);
for (const id of ['rename-section', 'shorten-label', 'particle-radius', 'collapse-appearance']) {
  const row = organization.find(task => task.id === id);
  for (const version of ['2.2.1', '2.3.0']) {
    assert.deepEqual(row[version].trace.map(call => call.request.tool), ['edit'], `${row.id} has an exact edit and needs no read`);
  }
}
assert.equal(report.tasks.length, 30);
assert.equal(new Set(report.tasks.map(task => task.id)).size, 30);
const split = organization.find(task => task.id === 'split-shadow');
assert.match(split.dialstudio.trace[0].response, /moved .*shadowBlur.*shadowSpread.*shadowOpacity.*阴影/);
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
  for (const engine of ['dialstudio', '2.2.1', '2.3.0']) {
    const run = task[engine];
    assert.equal(run.processMs?.length, run.calls, `${task.id}: each tool call has a fresh process timing`);
    assert.ok(run.processMs.every(ms => Number.isFinite(ms) && ms > 0));
    assert.ok(run.processMs.reduce((total, ms) => total + ms, 0) <= run.ms);
  }
}
for (const [category, calls] of [['add', 40], ['change', 11], ['organize', 10]]) {
  const group = report.summary[category];
  assert.equal(group.tasks, 10);
  assert.equal(group.dialstudio.calls, calls);
  for (const version of ['2.2.1', '2.3.0']) {
    const baseline = group[version];
    const expected = category === 'organize' ? 16 : 20;
    assert.equal(baseline.calls, expected);
    assert.equal(baseline.ratios.calls, expected / calls);
    assert.ok(baseline.gaps.includes('calls'));
    for (const metric of ['tokens', 'ms']) {
      assert.ok(baseline.ratios[metric] > 0);
      assert.equal(baseline.ratios[metric], baseline[metric] / group.dialstudio[metric]);
    }
  }
}
console.log('✓ 30 matched speed tasks, both published baselines, persistence and unscored probes');
