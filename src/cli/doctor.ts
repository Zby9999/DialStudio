import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WORKBENCH_SCRIPT } from '../workbench/html';
import { WORKBENCH_PATH } from '../workbench/protocol';
import { lineOf } from '../source/module';
import { findConfig } from './config-files';
import { dependencies, detect } from './init';
import { agentDir, planCopy, planNote } from './skill';
import { inspectSources, wiredConfig } from './doctor-source';

type Finding = { status: 'pass' | 'warn' | 'error'; id: string; file: string; line: number; message: string };
type Add = (finding: Finding) => void;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const directory = (file: string) => fs.statSync(file, { throwIfNoEntry: false })?.isDirectory();

function difference(before: string, after: string) {
  const lines = before.split('\n');
  const next = after.split('\n');
  const index = lines.findIndex((line, i) => line !== next[i]);
  return index < 0 ? lines.length + 1 : index + 1;
}

// Ask the installer for its read-only plan. Never call write during diagnosis.
function skills(root: string, add: Add) {
  const shared = path.join(os.homedir(), '.agents');
  const codex = agentDir('CODEX_HOME', '.codex');
  const pi = agentDir('PI_CODING_AGENT_DIR', '.pi', 'agent');
  function check(base: string, project: boolean, note?: string) {
    const fix = 'Run mallestudio install-skill' + (project ? ' --project' : '') + '.';
    const id = (project ? 'project-' : 'user-') + (note ? 'entry' : 'skill');
    const status = project ? 'error' : 'warn';
    const location = (file: string) => project ? path.relative(root, file) : file;
    const file = location(path.join(base, note ? 'AGENTS.md' : 'skills/mallestudio/SKILL.md'));
    try {
      if (note) {
        const plan = planNote(base, note);
        if (plan.changed) {
          add({ status, id, file, line: difference(plan.before, plan.after), message: 'Missing or stale entry. ' + fix });
          return;
        }
      } else {
        const plan = planCopy(base);
        if (plan.changed) {
          for (const update of plan.updates) {
            const exists = fs.existsSync(update.file);
            if (!exists && !fs.existsSync(plan.target) && path.basename(update.file) !== 'SKILL.md') continue;
            const line = exists ? difference(fs.readFileSync(update.file, 'utf8'), update.text) : 1;
            add({ status, id, file: location(update.file), line, message: (exists ? 'Stale Skill file. ' : 'Missing Skill file. ') + fix });
          }
          return;
        }
      }
      add({ status: 'pass', id, file, line: 1, message: 'Up to date.' });
    } catch (error) {
      add({ status, id, file, line: 1, message: message(error) + '. ' + fix });
    }
  }
  for (const dir of ['.agents', '.claude']) check(path.join(root, dir), true);
  check(root, true, '.agents/skills/mallestudio/SKILL.md');
  check(shared, false);
  check(agentDir('CLAUDE_CONFIG_DIR', '.claude'), false);
  if (directory(codex)) {
    check(codex, false);
    check(codex, false, path.join(codex, 'skills/mallestudio/SKILL.md'));
  }
  if (directory(pi)) check(pi, false, path.join(shared, 'skills/mallestudio/SKILL.md'));
}

function wiring(root: string, add: Add) {
  let file = 'package.json';
  try {
    const project = detect(root, false);
    const { kind } = project;
    if (kind === 'plain') {
      file = 'index.html';
      const html = fs.readFileSync(path.join(root, file), 'utf8').replace(/<!--[\s\S]*?-->/g, part => part.replace(/[^\n]/g, ' '));
      const legacy = /<(?:link|script)\b[^>]*\s(?:src|href)\s*=\s*["']?(?:\.?\/)?vendor\/dialstudio\//i.exec(html);
      if (legacy) {
        add({ id: 'host', status: 'error', file, line: lineOf(html, legacy.index),
          message: 'Remove duplicate old tags or replace vendor/dialstudio/ with vendor/mallestudio/. Run mallestudio init.' });
        return;
      }
      for (const [tag, attr, asset] of [['script', 'src', 'browser.global.js'], ['link', 'href', 'styles.css']]) {
        const tags = html.match(new RegExp('<' + tag + '\\b[^>]*>', 'gi')) ?? [];
        const found = tags.some(t => {
          const url = new RegExp('\\s' + attr + '\\s*=\\s*["\']?([^"\'\\s>]+)', 'i').exec(t)?.[1].split(/[?#]/)[0];
          if (!url?.endsWith('/' + asset) || url.includes('vendor/dialstudio/')) return false;
          if (tag === 'link' && !/\srel\s*=\s*["']?stylesheet\b/i.test(t)) return false;
          if (/^(https?:)?\/\//.test(url)) return /\/mallestudio(?:@[^/]+)?\//.test(url);
          const local = path.join(root, url);
          if (path.relative(root, local).startsWith('..') || !fs.statSync(local, { throwIfNoEntry: false })?.isFile()) return false;
          const contents = fs.readFileSync(local, 'utf8');
          return tag === 'script' ? contents.includes('createDialKit') && contents.includes('isInWorkbench')
            : contents.includes('.dialkit-panel-toolbar');
        });
        if (!found) throw new Error('Load vendor/mallestudio/' + asset + ' in <head>. Check existing tags before rerunning init');
      }
    } else {
      const deps = dependencies(project.pkg);
      if (!deps.mallestudio || (project.react && !deps.motion)) throw new Error('Install mallestudio and, for React, motion');
      const config = findConfig(root, kind);
      file = config ? path.basename(config) : kind + '.config.mjs';
      if (!config || !wiredConfig(config, kind)) throw new Error(kind === 'vite'
        ? 'Add dialkit() from mallestudio/vite to the exported plugins array'
        : 'Wrap the exported config in withDialKit() from mallestudio/next');
    }
    add({ id: 'host', status: 'pass', file, line: 1, message: kind + ' wiring found.' });
  } catch (error) {
    add({ id: 'host', status: 'error', file, line: (error as { loc?: { line: number } }).loc?.line ?? 1, message: message(error) + '. Run mallestudio init.' });
  }
}

async function live(input: string) {
  const url = new URL(input);
  if (!/^https?:$/.test(url.protocol)) throw new Error('Expected an HTTP(S) Workbench URL');
  url.search = url.hash = '';
  if (url.pathname.endsWith('/')) url.pathname = url.pathname.slice(0, -1) || '/';
  if (!url.pathname.endsWith('/' + WORKBENCH_PATH)) url.pathname = path.posix.join(url.pathname, WORKBENCH_PATH);
  const get = async (target: URL) => {
    const response = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (response.status !== 200) throw new Error(target.href + ' returned HTTP ' + response.status);
    return response;
  };
  const html = await (await get(url)).text();
  const script = /<script type="module" src="([^"]+)"/.exec(html)?.[1];
  const expected = new URL(url.href + '/' + WORKBENCH_SCRIPT);
  if (!html.includes('id="dialstudio-workbench"') || !script || new URL(script.replace(/&amp;/g, '&'), url).href !== expected.href) {
    throw new Error(url.href + ' did not serve the Workbench HTML');
  }
  const response = await get(expected);
  if (!/javascript/i.test(response.headers.get('content-type') ?? '') || !(await response.text()).includes('dialstudio-workbench')) {
    throw new Error(expected.href + ' did not serve the Workbench script');
  }
  return url.href;
}

export async function doctor(args: string[]) {
  const findings: Finding[] = [];
  const add: Add = finding => findings.push(finding);
  let root = process.cwd();
  let url: string | undefined;
  try {
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg === '--json') continue;
      if (arg !== '--root' && arg !== '--url') throw new Error('Unknown doctor option ' + arg);
      const value = args[++i];
      if (!value || value.startsWith('-')) throw new Error(arg + ' needs a value');
      if (arg === '--root') root = path.resolve(value);
      else url = value;
    }
    if (!directory(root)) throw new Error('Choose an existing project with --root <dir>.');
    skills(root, add);
    wiring(root, add);
    const data = !!directory(path.join(root, 'dialstudio'));
    add({ id: 'data', status: data ? 'pass' : 'error', file: 'dialstudio/', line: 1,
      message: data ? 'Data directory found.' : 'Missing data directory. Run mallestudio init.' });
    const work = path.join(root, 'dialstudio/works/default');
    if (directory(work) && !fs.existsSync(path.join(root, 'dialstudio/studio.json')) &&
        fs.readdirSync(work).filter(name => name.endsWith('.json')).length > 1) {
      add({ id: 'works', status: 'warn', file: 'dialstudio/works/default/', line: 1,
        message: 'Multiple Subjects can share one Work. To compare independent Works, declare them in dialstudio/studio.json.' });
    }
    const start = findings.length;
    inspectSources(root, data, (id, file, line, message, warn) => add({ id, file, line, message, status: warn ? 'warn' : 'error' }));
    if (start === findings.length) add({ id: 'layout', status: 'pass', file: '.', line: 1, message: 'No layout conflicts found.' });
    if (!url) add({ id: 'live', status: 'warn', file: '/__dialstudio', line: 1, message: 'Connectivity unchecked. Start the dev server and run mallestudio doctor --url <printed-workbench-url>.' });
    else {
      try {
        add({ id: 'live', status: 'pass', file: await live(url), line: 1, message: 'Workbench and script served.' });
      } catch (error) {
        add({ id: 'live', status: 'error', file: url, line: 1, message: message(error) + '. Start the dev server and retry with its printed Workbench URL.' });
      }
    }
  } catch (error) {
    add({ id: 'doctor', status: 'error', file: root, line: 1, message: message(error) });
  }
  const ok = !findings.some(f => f.status === 'error');
  if (args.includes('--json')) console.log(JSON.stringify({ root, ok, findings }));
  else for (const f of findings) console.log('[' + f.status + '] ' + f.file + ':' + f.line + ' ' + f.message);
  return ok ? 0 : 1;
}
