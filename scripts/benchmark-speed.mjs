// Offline tool-workflow benchmark (#31). Only fresh scratch copies see a write.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { getEncoding } from 'js-tiktoken';
import { snapshot } from './lib/skill-eval.mjs';
import { pageChange, tasks, tidy } from './lib/speed-tasks.mjs';
import { readConfig, sourceFile } from './lib/speed-source.mjs';
import { prepareUpstream, upstream } from './lib/speed-upstream.mjs';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const fileTool = path.join(root, 'scripts/lib/speed-file-tool.mjs');
const encoding = 'o200k_base';
const tokenizer = getEncoding(encoding);

function fixture(scratch, name) {
  const dir = fs.mkdtempSync(path.join(scratch, name));
  const fixtures = path.join(root, 'eval/skill/fixtures');
  fs.cpSync(path.join(fixtures, name === 'page' ? 'landing' : name), dir, { recursive: true });
  if (name === 'page') {
    for (const { subject, fixture } of pageChange.components) {
      if (fixture === 'landing') continue;
      for (const file of [sourceFile(subject), `dialstudio/works/default/${subject}.json`]) {
        fs.copyFileSync(path.join(fixtures, fixture, file), path.join(dir, file));
      }
    }
    const main = path.join(dir, 'src/main.tsx');
    const imports = "import { Banner } from './Banner';\nimport { Panel } from './Panel';\n";
    fs.writeFileSync(main, imports + fs.readFileSync(main, 'utf8').replace('<Hero />', '<Banner />\n    <Hero />\n    <Panel />'));
  }
  return dir;
}

function measure(dir, work) {
  const trace = [];
  const processMs = [];
  function call(request, code = 0) {
    const isCli = request.tool === 'mallestudio';
    const args = isCli ? [cli, ...request.args] : [fileTool];
    const input = isCli ? undefined : JSON.stringify(request);
    const started = performance.now();
    const result = spawnSync(process.execPath, args, { cwd: dir, input, encoding: 'utf8' });
    processMs.push(performance.now() - started);
    if (result.error) throw result.error;
    assert.equal(result.status, code, result.stderr || result.stdout);
    const response = result.stdout + result.stderr;
    trace.push({ request, response, code });
    return response;
  }
  const start = performance.now();
  work({
    mallestudio: (...args) => call({ tool: 'mallestudio', args }),
    reject: (...args) => call({ tool: 'mallestudio', args }, 1),
    read: (file, subject) => call({ tool: 'read', file, subject }),
    edit: (file, edits) => call({ tool: 'edit', file, edits }),
    readMany: files => JSON.parse(call({ tool: 'read', files })),
    editMany: files => call({ tool: 'edit', files }),
  });
  const ms = performance.now() - start;
  let tokens = 0;
  for (const { request, response } of trace) {
    tokens += tokenizer.encode(JSON.stringify(request)).length + tokenizer.encode(response).length;
  }
  return { calls: trace.length, tokens, ms, processMs, trace };
}

const versions = ['2.2.1', '2.3.0'];
const verifiers = Object.fromEntries(versions.map(version => [version, upstream(version)]));

function upstreamEdits(task, { read, edit }, { declarationOnly = false } = {}) {
  for (const part of task.components ?? [task]) {
    const file = sourceFile(part.subject);
    // Read only when the edit needs the existing value, group members or insertion point.
    const edits = Array.isArray(part.edits) ? part.edits : part.edits(readConfig(read(file, declarationOnly ? part.subject : undefined), part.subject));
    edit(file, edits);
  }
}

function groupedEdits(task, { readMany, editMany }) {
  const files = task.components.map(part => sourceFile(part.subject));
  const texts = readMany(files);
  editMany(task.components.map((part, i) => ({
    file: files[i], edits: part.edits(readConfig(texts[i], part.subject)),
  })));
}

function benchmark(scratch, task, run) {
  const { id, fixture: name, category, subject } = task;
  const dir = fixture(scratch, name);
  const before = snapshot(dir);
  const arms = [{ name: 'mallestudio', dir, run: task.run }];
  if (task.full) arms.push({ name: 'full', dir: fixture(scratch, name), run: task.full });
  const variants = task.components
    ? { grouped: groupedEdits }
    : { declaration: (task, tools) => upstreamEdits(task, tools, { declarationOnly: true }) };
  for (const version of versions) {
    for (const [variant, recipe] of Object.entries({ standard: upstreamEdits, ...variants })) {
      const project = fixture(scratch, name);
      prepareUpstream(project, before);
      const verify = verifiers[version];
      verify(snapshot(project).sources, before, subject);
      arms.push({
        name: variant === 'standard' ? version : version + '-' + variant,
        dir: project, run: tools => recipe(task, tools), verify,
      });
    }
  }

  // Rotate the first tool every repetition. All decoding and verification of
  // the final files happens after timing every workflow in this repetition.
  const row = { id, fixture: name, category };
  for (let i = 0; i < arms.length; i++) {
    const arm = arms[(i + run) % arms.length];
    row[arm.name] = measure(arm.dir, arm.run);
  }
  const after = snapshot(dir);
  task.check(before, after);
  for (const arm of arms) {
    if (arm.verify) row[arm.name].panel = arm.verify(snapshot(arm.dir).sources, after, subject);
    if (arm.name === 'full') {
      assert.deepEqual(snapshot(arm.dir), after, `${id}: brief and full replies must produce identical files`);
    }
  }
  return row;
}

// The change checks reopened the files after each process exited, including all
// defaults and source. Count any agent calls following set in those same traces.
function persistence(rows) {
  const changes = rows.filter(row => row.category === 'change');
  let extraCalls = 0;
  for (const { mallestudio: { trace } } of changes) {
    const set = trace.findIndex(call => call.request.args?.[0] === 'set');
    assert.ok(set >= 0);
    extraCalls += trace.length - set - 1;
  }
  assert.equal(extraCalls, 0);
  return { changesVerified: changes.length, extraCalls };
}

// A plain script uses a global controller rather than a package import. Use the
// same site and vendored build as the live test, with its last declaration on disk.
function nativeSite(scratch) {
  const site = fs.mkdtempSync(path.join(scratch, 'native-'));
  fs.cpSync(path.join(root, 'scripts/fixtures/vanilla-host'), site, { recursive: true });
  const vendor = path.join(site, 'vendor/mallestudio');
  fs.mkdirSync(vendor, { recursive: true });
  for (const name of ['browser.global.js', 'styles.css']) {
    fs.copyFileSync(path.join(root, 'dist/vanilla', name), path.join(vendor, name));
  }
  const file = path.join(site, 'dialstudio/works/default/hero.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const defaults = { size: 40, gap: 8 };
  const slider = { type: 'slider', min: 0, max: 100, step: 1 };
  const controls = { size: slider, gap: { ...slider, max: 32 } };
  const values = { ...defaults, size: 55 };
  fs.writeFileSync(file, JSON.stringify({ defaults, values, declared: { label: 'Hero', controls } }));
  const script = path.join(site, 'app.js');
  const original = fs.readFileSync(script, 'utf8');
  const anchor = "document.getElementById('box').style.width";
  const bind = access => `document.getElementById('box').style.filter = 'blur(' + ${access} + 'px)';\n  ${anchor}`;
  const run = measure(site, ({ mallestudio, edit }) => {
    const result = mallestudio('add', 'hero.blur', 'slider', '2', '0', '10', '0.1', '--label', '模糊');
    edit('app.js', [[anchor, bind(result.match(/in code: (.+)/)[1])]]);
    mallestudio('set', 'hero:模糊', '4');
    mallestudio('move', 'hero.blur', '--section', '效果');
  });
  const after = fs.readFileSync(script, 'utf8');
  assert.match(after, /DialKit\.createDialKit/);
  assert.equal(after, original.replace('gap: [8, 0, 32, 1]', 'gap: [8, 0, 32, 1], blur: [2, 0, 10, 0.1]')
    .replace(anchor, bind('hero.values.blur')));
  const hero = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(hero.defaults, { ...defaults, blur: 2 });
  assert.deepEqual(hero.values, { ...values, blur: 4 });
  assert.deepEqual(hero.declared.controls, { ...controls, blur: { ...slider, max: 10, step: 0.1 } });
  assert.deepEqual(hero.structure, { sections: [{ label: '效果', controls: ['blur'] }], controls: { blur: { label: '模糊' } } });
  return run;
}

// No upstream scores for distinct capabilities. These checks fail the run on a wrong outcome.
function probes(scratch) {
  const dir = fixture(scratch, 'landing');
  const before = snapshot(dir);
  const outOfRange = measure(dir, ({ reject }) => {
    assert.match(reject('set', 'card.radius', '42'), /outside 0\.\.40/);
  });
  assert.deepEqual(snapshot(dir), before);

  const archive = measure(dir, ({ mallestudio }) => {
    mallestudio('archive', 'card');
    mallestudio('set', 'card.radius', '26');
  });
  const expected = structuredClone(before);
  expected.subjects.card.structure.archived = true;
  expected.subjects.card.values.radius = 26;
  assert.deepEqual(snapshot(dir), expected);

  const pairDir = fixture(scratch, 'landing');
  const pair = measure(pairDir, ({ mallestudio }) => {
    mallestudio('add', 'card.padding', 'pair', 'padLeft=16', 'padRight=16', '0', '64',
      '--names', '左边距,右边距', '--label', '内边距', '--section', '布局', '--locked');
    mallestudio('set', 'card.padRight', '24');
  });
  const card = snapshot(pairDir).subjects.card;
  assert.deepEqual(card.declared.controls.padding.keys, ['padLeft', 'padRight']);
  assert.deepEqual(card.values, { ...before.subjects.card.values, padding: true, padLeft: 24, padRight: 24 });
  assert.deepEqual(card.defaults, { ...before.subjects.card.defaults, padding: true, padLeft: 16, padRight: 16 });

  const saveDir = fixture(scratch, 'landing');
  const save = measure(saveDir, ({ mallestudio }) => mallestudio('save', 'hero'));
  const saved = snapshot(saveDir);
  assert.equal(saved.subjects.hero.defaults.titleSize, 64);
  assert.deepEqual(saved.subjects.hero.values, before.subjects.hero.values);
  assert.equal(saved.sources['src/Hero.tsx'], before.sources['src/Hero.tsx'].replace('titleSize: [56,', 'titleSize: [64,'));
  return { pair, archive, outOfRange, save, native: nativeSite(scratch) };
}

// Compare the CLI with itself. Alternate the order, always from separate copies.
function tidyBatch(scratch, run) {
  const steps = fixture(scratch, tidy.fixture);
  const together = fixture(scratch, tidy.fixture);
  const before = snapshot(steps);
  const individual = () => measure(steps, ({ mallestudio }) => {
    for (const args of tidy.steps) mallestudio(...args);
  });
  const batch = () => measure(together, ({ mallestudio }) => mallestudio('batch', JSON.stringify(tidy.steps)));
  const result = run % 2 ? { batch: batch(), individual: individual() } : { individual: individual(), batch: batch() };
  tidy.check(before, snapshot(steps));
  tidy.check(before, snapshot(together));
  assert.equal(result.batch.trace[0].response, result.individual.trace.map(call => call.response).join(''));
  return result;
}

function repeat(id, run) {
  const results = Array.from({ length: runs }, (_, index) => run(index));
  const first = results[0];
  for (const name of Object.keys(first).filter(key => first[key].trace)) {
    const samples = results.map(row => {
      assert.deepEqual(row[name].trace, first[name].trace, `${id}: inconsistent ${name} traces`);
      return row[name].ms;
    });
    const median = [...samples].sort((a, b) => a - b)[Math.floor(runs / 2)];
    first[name] = { ...results[samples.indexOf(median)][name], samples };
  }
  return first;
}

const metrics = ['calls', 'tokens', 'ms'];
function summary(rows, suffix = '') {
  const result = {};
  for (const category of ['add', 'change', 'organize']) {
    const group = rows.filter(row => row.category === category);
    assert.equal(group.length, 10);
    const totals = { tasks: group.length };
    for (const name of ['mallestudio', ...versions]) {
      const key = name === 'mallestudio' ? name : name + suffix;
      totals[name] = {};
      for (const metric of metrics) {
        totals[name][metric] = group.reduce((sum, row) => sum + row[key][metric], 0);
      }
    }
    for (const version of versions) {
      const baseline = totals[version];
      baseline.ratios = Object.fromEntries(metrics.map(key => [key, baseline[key] / totals.mallestudio[key]]));
      baseline.gaps = metrics.filter(key => baseline.ratios[key] < 10);
    }
    result[category] = totals;
  }
  return result;
}

function print(report) {
  function stats({ calls, tokens, ms }) {
    return `${calls} / ${tokens} / ${ms.toFixed(3)}`;
  }
  console.log(`Offline tool execution · ${runs} runs · ${report.host} · ${encoding}\n`);
  console.log('Each cell gives calls / tokens / ms. Ratios are upstream divided by Dialstudio.\n');
  console.log('| Task | Fixture | Dialstudio | DialKit 2.2.1 | DialKit 2.3.0 |');
  console.log('| --- | --- | ---: | ---: | ---: |');
  for (const row of report.tasks) {
    console.log(`| ${row.category} / ${row.id} | ${row.fixture} | ${stats(row.mallestudio)} | ${stats(row['2.2.1'])} | ${stats(row['2.3.0'])} |`);
  }
  console.log('\n| Category | Version | Dialstudio | Upstream | Ratios | Below 10× |');
  console.log('| --- | --- | ---: | ---: | ---: | --- |');
  for (const [label, table] of [['', report.summary], [' declaration', report.declarationReads]]) {
    for (const [category, group] of Object.entries(table)) {
      for (const version of versions) {
        const base = group[version];
        const ratios = metrics.map(key => +base.ratios[key].toPrecision(4) + '×').join(' / ');
        console.log(`| ${category} | ${version}${label} | ${stats(group.mallestudio)} | ${stats(base)} | ${ratios} | ${base.gaps.join(', ') || 'none'} |`);
      }
    }
  }
  const { changesVerified, extraCalls } = report.persistence;
  console.log(`\n${changesVerified} changes persisted with ${extraCalls} extra calls. Explicit Save took ${report.probes.save.calls} call.`);
  console.log('Locked pair, archived Subject, out-of-range refusal and bundler-free site verified separately.');
  const page = report.pageChange;
  console.log(`\nOrganization with full replies: ${stats(report.fullOutput)}.`);
  console.log('Separate page request across six files (excluded from the 30 tasks):');
  for (const name of ['mallestudio', ...versions, ...versions.map(v => v + '-grouped')]) {
    console.log(`${name}  ${stats(page[name])}`);
  }
  console.log('Separate Card and Banner tidy request (Dialstudio against itself, excluded from the 30 tasks):');
  console.log(`individual  ${stats(report.tidyBatch.individual)}`);
  console.log(`batch  ${stats(report.tidyBatch.batch)}`);
}

const { values } = parseArgs({ options: { json: { type: 'boolean' }, runs: { type: 'string', default: '3' } } });
const runs = Number(values.runs);
assert.ok(Number.isSafeInteger(runs) && runs > 0 && runs % 2 === 1, '--runs must be a positive odd number');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-speed-'));
try {
  const rows = tasks.map(task => {
    try {
      return repeat(task.id, run => benchmark(scratch, task, run));
    } catch (cause) {
      throw new Error(`Benchmark task ${task.id} failed on ${task.fixture}`, { cause });
    }
  });
  const host = `Node ${process.version} on ${process.platform} ${process.arch} (${os.cpus()[0].model})`;
  const fullOutput = Object.fromEntries(metrics.map(metric =>
    [metric, rows.reduce((total, row) => total + (row.full?.[metric] ?? 0), 0)]));
  const report = { host, encoding, runs, tasks: rows, persistence: persistence(rows), probes: probes(scratch),
    summary: summary(rows), declarationReads: summary(rows, '-declaration'), fullOutput,
    pageChange: repeat(pageChange.id, run => benchmark(scratch, pageChange, run)),
    tidyBatch: repeat('tidy', index => tidyBatch(scratch, index)) };
  if (values.json) console.log(JSON.stringify(report));
  else print(report);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
