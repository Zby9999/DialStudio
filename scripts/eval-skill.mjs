// npm run eval:skill [-- <case id>... --model <model> --jobs <n> --keep]
// The Skill eval (issue #28): a fresh agent that has only the Dialstudio Skill works each case of eval/skill/cases.json
// on its own copy of the case's fixture; the checker (scripts/lib/skill-eval.mjs) compares the result with the reviewed
// answer. Prints one line per case, then a summary with what the runs cost. Not part of npm test: it calls a model.
//
// The agent is Claude Code run headless (`claude -p`) with:
//   - a temporary HOME holding only the Skill, installed there by `mallestudio install-skill` (never the real home);
//   - no MCP servers, no web tools, no subagents; Bash for `mallestudio`, `npx tsc`, `cd` and read-only commands
//     (ls, cat, head, tail, grep, find, wc) plus `sed`; the file tools denied under the real home folder and this
//     repo, so the answers stay out of reach;
//   - the fixture copy as its working folder, with a copy of the built package (`package.json`, `dist` without source
//     maps, `skills`) and the page's packages linked in (no downloads: npm runs offline).
// It signs in with ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN (`claude setup-token`) from the environment, passed
// through to the temporary HOME; nothing else from this environment reaches it.
// Transcripts, the project after each case and the results are kept in .eval-runs/<time>/ (git-ignored).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkCase, loadCases, snapshot } from './lib/skill-eval.mjs';
import { optics, opticsSnapshot, checkOptics } from './lib/skill-optics.mjs';

const root = path.resolve(import.meta.dirname, '..');
const evalDir = path.join(root, 'eval/skill');
const cli = path.join(root, 'dist/writer/cli.js');

const USAGE = `usage: npm run eval:skill -- [<case id>...] [--model <model>] [--jobs <n>] [--max-turns <n>] [--keep] [--agent <command>]
  <case id>     run only these cases (default: all of eval/skill/cases.json)
  --optics      run the separate optical plates layout case instead of frozen v1
  --model       the model the agent runs on (default: claude's own default)
  --jobs        cases run at once (default 3)
  --max-turns   turns an agent may take on one case (default 40)
  --keep        keep the temporary HOME and the fixture copies
  --agent       run this command instead of claude, in the fixture copy, with the request in EVAL_REQUEST (to try the runner)`;

function parseArgs(argv) {
  const options = { ids: [], model: null, jobs: 3, maxTurns: 40, keep: false, agent: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[++i];
    };
    if (arg === '--model') options.model = value();
    else if (arg === '--optics') options.optics = true;
    else if (arg === '--jobs') options.jobs = Number(value());
    else if (arg === '--max-turns') options.maxTurns = Number(value());
    else if (arg === '--keep') options.keep = true;
    else if (arg === '--agent') options.agent = value();
    else if (arg === '--help' || arg === '-h') { console.log(USAGE); process.exit(0); }
    else if (arg.startsWith('-')) throw new Error(`unknown option ${arg}`);
    else options.ids.push(arg);
  }
  if (!Number.isInteger(options.jobs) || options.jobs < 1) throw new Error('--jobs is a whole number from 1');
  if (!Number.isInteger(options.maxTurns) || options.maxTurns < 1) throw new Error('--max-turns is a whole number from 1');
  return options;
}

// The agent may not ask: nobody answers in a headless run. This says so and nothing about which control to choose.
const SYSTEM_NOTE = 'This is a non-interactive run: nobody will answer questions. Do what you can on your own. '
  + 'If something needs the user\'s yes first, leave it undone and say so at the end.';
// Agents chain `cd <project> && …` and read with cat, grep and sed; a trial run (#28) had those refused. No interpreter
// (node, python) is allowed: it would reach anything.
const BASH = ['mallestudio', 'npx mallestudio', 'npx tsc', 'tsc', 'cd', 'ls', 'cat', 'head', 'tail', 'grep', 'find', 'wc', 'sed'];
const TOOLS = [...BASH.map((command) => `Bash(${command}:*)`), 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Skill'];
// The real home folder and this repo (which holds the answers) are out of bounds for the file tools.
const DENIED = [...new Set([os.homedir(), root])].flatMap((dir) => ['Read', 'Glob', 'Grep', 'Edit', 'Write'].map((tool) => `${tool}(/${dir}/**)`));
const AUTH = ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'];
// Packages the fixtures import, linked from this repo's node_modules so the agent can typecheck without downloading.
const LINKED = ['react', 'react-dom', 'motion', '@types/react', '@types/react-dom', 'typescript'];

/** A clean environment for the agent: the temporary HOME, the fixture's bin first on PATH, and the sign-in only. */
function agentEnv(home, work) {
  const env = {
    HOME: home,
    USERPROFILE: home,
    PATH: `${path.join(work, 'node_modules/.bin')}${path.delimiter}${process.env.PATH}`,
    TMPDIR: os.tmpdir(),
    LANG: process.env.LANG ?? 'en_US.UTF-8',
    npm_config_offline: 'true',
    npm_config_update_notifier: 'false',
    DISABLE_AUTOUPDATER: '1',
  };
  for (const key of ['USER', 'LOGNAME', 'SHELL', 'TERM']) if (process.env[key]) env[key] = process.env[key];
  for (const key of AUTH) if (process.env[key]) env[key] = process.env[key];
  return env;
}

/**
 * Copies a case's fixture and the built `mallestudio` package into it (a copy, so the agent can read its types: the file
 * tools are denied under this repo), and links the page's packages. The command line bundles its own dependencies.
 */
function prepareFixture(evalCase, dir) {
  fs.cpSync(path.join(evalDir, 'fixtures', evalCase.fixture), dir, { recursive: true });
  const modules = path.join(dir, 'node_modules');
  fs.mkdirSync(path.join(modules, '.bin'), { recursive: true });
  const pkg = path.join(modules, 'mallestudio');
  fs.mkdirSync(pkg);
  for (const name of ['package.json', 'dist', 'skills']) {
    fs.cpSync(path.join(root, name), path.join(pkg, name), { recursive: true, filter: (file) => !file.endsWith('.map') });
  }
  fs.symlinkSync(path.join(pkg, 'dist/writer/cli.js'), path.join(modules, '.bin/mallestudio'));
  for (const name of LINKED) {
    const source = path.join(root, 'node_modules', name);
    if (!fs.existsSync(source)) continue;
    fs.mkdirSync(path.dirname(path.join(modules, name)), { recursive: true });
    fs.symlinkSync(source, path.join(modules, name), 'dir');
  }
  const tsc = path.join(root, 'node_modules/typescript/bin/tsc');
  if (fs.existsSync(tsc)) fs.symlinkSync(tsc, path.join(modules, '.bin/tsc'));
}

/** Runs one agent to the end. Resolves with what it said about cost and tools; never rejects. */
function runAgent(options, evalCase, work, home, transcriptFile) {
  const command = options.agent
    ? { cmd: '/bin/sh', args: ['-c', options.agent] }
    : {
        cmd: 'claude',
        args: [
          '-p', evalCase.request,
          '--output-format', 'stream-json', '--verbose',
          '--permission-mode', 'acceptEdits',
          '--allowedTools', ...TOOLS,
          '--disallowedTools', 'WebFetch', 'WebSearch', 'Task', 'Agent', ...DENIED,
          '--strict-mcp-config',
          '--max-turns', String(options.maxTurns),
          '--append-system-prompt', SYSTEM_NOTE,
          ...(options.model ? ['--model', options.model] : []),
        ],
      };
  const started = Date.now();
  return new Promise((resolve) => {
    const out = fs.createWriteStream(transcriptFile);
    const child = spawn(command.cmd, command.args, {
      cwd: work,
      env: { ...agentEnv(home, work), EVAL_REQUEST: evalCase.request },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let buffer = '';
    let stderr = '';
    const stats = { cost: 0, turns: 0, tools: 0, skill: false, error: null, result: null };
    const read = (line) => {
      if (!line.trim()) return;
      let event;
      try { event = JSON.parse(line); } catch { return; }
      if (event.type === 'assistant') {
        for (const part of event.message?.content ?? []) {
          if (part.type !== 'tool_use') continue;
          stats.tools++;
          if (part.name === 'Skill' || JSON.stringify(part.input ?? {}).includes('skills/mallestudio')) stats.skill = true;
        }
      } else if (event.type === 'result') {
        stats.cost = event.total_cost_usd ?? 0;
        stats.turns = event.num_turns ?? 0;
        stats.result = event.result ?? null;
        if (event.is_error) stats.error = event.api_error ?? event.result ?? event.subtype ?? 'error';
      }
    };
    child.stdout.on('data', (chunk) => {
      out.write(chunk);
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      lines.forEach(read);
    });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => { stats.error = error.message; });
    child.on('close', (code) => {
      read(buffer);
      out.end();
      if (code !== 0 && !stats.error) stats.error = (stderr.trim().split('\n').pop() || `exited with ${code}`);
      resolve({ ...stats, seconds: (Date.now() - started) / 1000 });
    });
  });
}

const money = (usd) => `$${usd.toFixed(2)}`;
const clock = (seconds) => (seconds >= 60 ? `${Math.floor(seconds / 60)}m${String(Math.round(seconds % 60)).padStart(2, '0')}s` : `${Math.round(seconds)}s`);

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(cli)) throw new Error('dist/ is missing: run npm run build first');
  const { cases: all, version } = options.optics ? optics : loadCases(evalDir);
  const unknown = options.ids.filter((id) => !all.some((c) => c.id === id));
  if (unknown.length) throw new Error(`no case ${unknown.join(', ')}`);
  const cases = options.ids.length ? all.filter((c) => options.ids.includes(c.id)) : all;
  if (!options.agent && !AUTH.some((key) => process.env[key])) {
    throw new Error(`the agent signs in with ${AUTH.join(' or ')} (claude setup-token); neither is set`);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const runDir = path.join(root, '.eval-runs', stamp);
  fs.mkdirSync(runDir, { recursive: true });
  const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-eval-')));
  const home = path.join(scratch, 'home');
  fs.mkdirSync(home);
  const install = spawnSync(process.execPath, [cli, 'install-skill'], { cwd: scratch, encoding: 'utf8', env: agentEnv(home, scratch) });
  if (install.status !== 0) throw new Error(`install-skill failed: ${install.stderr || install.stdout}`);

  console.log(`Skill eval: ${cases.length} case${cases.length === 1 ? '' : 's'} of ${version}, agent ${options.agent ? `"${options.agent}"` : `claude -p${options.model ? ` --model ${options.model}` : ''}`}, ${options.jobs} at once`);
  console.log(`Skill installed in a temporary HOME (${home}); runs kept in ${path.relative(root, runDir)}/\n`);

  const results = [];
  let next = 0;
  let stop = null;
  async function worker() {
    while (next < cases.length && !stop) {
      const evalCase = cases[next++];
      const work = path.join(scratch, 'work', evalCase.id);
      const caseDir = path.join(runDir, evalCase.id);
      fs.mkdirSync(caseDir, { recursive: true });
      let agent = { cost: 0, turns: 0, tools: 0, skill: false, error: null, seconds: 0 };
      let check;
      try {
        prepareFixture(evalCase, work);
        const before = snapshot(work);
        agent = await runAgent(options, evalCase, work, home, path.join(caseDir, 'transcript.jsonl'));
        // What the agent said at the end: the checker reads it for cases that want a question or a pointer.
        const after = { ...(options.optics ? opticsSnapshot(work) : snapshot(work)), reply: agent.result ?? '' };
        fs.writeFileSync(path.join(caseDir, 'after.json'), `${JSON.stringify({ case: evalCase.id, after }, null, 2)}\n`);
        check = agent.error ? { pass: false, produced: [], problems: [{ kind: 'error', message: agent.error }] } : options.optics ? checkOptics(after) : checkCase(evalCase, before, after);
      } catch (error) {
        check = { pass: false, produced: [], problems: [{ kind: 'error', message: `the runner failed: ${error.message}` }] };
      }
      const result = { id: evalCase.id, area: evalCase.area, hard: Boolean(evalCase.hard), ...check, agent };
      fs.writeFileSync(path.join(caseDir, 'result.json'), JSON.stringify(result, null, 2));
      results.push(result);
      printCase(result);
      if (/no_credential|not logged in|authentication/i.test(agent.error ?? '')) stop = agent.error;
    }
  }
  const started = Date.now();
  await Promise.all(Array.from({ length: Math.min(options.jobs, cases.length) }, worker));
  if (stop) console.log(`\nstopped: the agent could not sign in (${stop})`);

  const summary = summarize(results, cases.length, (Date.now() - started) / 1000);
  fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify({ version, model: options.model, ...summary, results: results.map(({ id, pass, problems }) => ({ id, pass, problems })) }, null, 2));
  if (!options.keep) fs.rmSync(scratch, { recursive: true, force: true });
  else console.log(`kept: ${scratch}`);
  process.exitCode = summary.passed === cases.length ? 0 : 1;
}

function printCase(r) {
  const cost = `${money(r.agent.cost)} · ${r.agent.turns} turns · ${r.agent.tools} tools · ${clock(r.agent.seconds)}${r.agent.skill ? '' : ' · Skill not opened'}`;
  console.log(`${r.pass ? '✓' : '✗'} ${r.id.padEnd(30)} ${(r.produced.join(', ') || 'nothing added').padEnd(40)} ${cost}`);
  for (const p of r.problems) console.log(`    ${p.kind}: ${p.message}`);
}

function summarize(results, total, seconds) {
  const passed = results.filter((r) => r.pass).length;
  const wrongChoice = results.filter((r) => r.problems.some((p) => p.kind === 'choice')).length;
  const otherFailures = results.filter((r) => !r.pass && !r.problems.some((p) => p.kind === 'choice')).length;
  const cost = results.reduce((sum, r) => sum + r.agent.cost, 0);
  const turns = results.reduce((sum, r) => sum + r.agent.turns, 0);
  const hard = results.filter((r) => r.hard);
  const byArea = {};
  for (const r of results) {
    byArea[r.area] ??= { passed: 0, total: 0 };
    byArea[r.area].total++;
    if (r.pass) byArea[r.area].passed++;
  }
  console.log(`\n${passed}/${total} passed · wrong choice in ${wrongChoice} (the bar is at most 1) · other failures ${otherFailures}${results.length < total ? ` · ${total - results.length} not run` : ''}`);
  console.log(`by area: ${Object.entries(byArea).map(([area, a]) => `${area} ${a.passed}/${a.total}`).join(' · ')}`);
  const hardSummary = { passed: hard.filter((r) => r.pass).length, total: hard.length, wrongChoice: hard.filter((r) => r.problems.some((p) => p.kind === 'choice')).length };
  if (hard.length) console.log(`hard cases: ${hardSummary.passed}/${hardSummary.total} passed · wrong choice in ${hardSummary.wrongChoice}`);
  console.log(`cost ${money(cost)} · ${turns} turns · ${clock(seconds)} wall time`);
  return { passed, total, wrongChoice, otherFailures, cost, turns, seconds, byArea, hard: hardSummary };
}

main().catch((error) => {
  console.error(`eval: ${error.message}`);
  process.exitCode = 1;
});
