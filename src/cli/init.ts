// `mallestudio init` (issue #26): set a project up for Dialstudio with one command.
//
// Steps, in order; each says what it did, or that it was already done, so running init again changes nothing:
//
//   detect     Next.js (`next` in package.json), Vite (`vite` in package.json, or a vite.config), or a site without a
//              bundler (an index.html and neither); React when package.json has `react`; the package manager by its
//              lock file.
//   install    Next.js and Vite: the package (and `motion` for React) with the project's package manager, unless
//              package.json lists them. A site without a bundler: the vanilla browser build and its styles copied from
//              this package into vendor/mallestudio/ (nothing to install; `mallestudio serve` is the dev server).
//   wire       Vite: `dialkit()` from mallestudio/vite in the config's plugins. Next.js: the config's export wrapped in
//              `withDialKit(…)` from mallestudio/next. No bundler: the stylesheet and script tags in index.html's head.
//              A config that does not exist yet is created.
//   folder     dialstudio/works/default, where the Subject files go.
//   skill      Sync the project Skill and AGENTS.md unless --no-skill was requested.
//   workbench  Start the dev server on a free port, wait for the Workbench address it prints, fetch the workbench, its
//              script and the page through it, and stop the server. `--no-start` skips this step.
//
// A step that cannot be done stops init: `error: init stopped at <step>: <reason>` on stderr, exit 1. Steps before it
// stay done, and running init again after fixing the cause carries on from there.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import MagicString from 'magic-string';
import { STUDIO_DIR, DEFAULT_WORK } from '../writer/protocol';
import { CommandError } from './subjects';
import { installProjectSkill } from './skill';
import { findConfig } from './config-files';
import { WORKBENCH_SCRIPT } from '../workbench/html';

export const INIT_USAGE = `  mallestudio init [<dir>] [--package <spec>] [--no-start] [--no-skill]
                                                    set a project up (Vite, Next.js or no bundler): install, add the
                                                    plugin or script tags, make dialstudio/, check the workbench opens;
                                                    --no-skill skips the project Skill and AGENTS.md entry;
                                                    --package installs <spec> (a version, a path or a .tgz) instead of mallestudio`;

export type InitResult = { code: number; err: string };
type Kind = 'vite' | 'next' | 'plain';
type Project = {
  dir: string;
  kind: Kind;
  react: boolean;
  manager: 'npm' | 'pnpm' | 'yarn' | 'bun';
  pkg: Record<string, any> | null;
};

const KIND_NAMES: Record<Kind, string> = { vite: 'Vite', next: 'Next.js', plain: 'a site without a bundler' };
const VENDOR_DIR = 'vendor/mallestudio';
const VENDOR_FILES = [['vanilla/browser.global.js', 'browser.global.js'], ['vanilla/styles.css', 'styles.css']] as const;
const START_TIMEOUT_MS = 120_000;

class StepError extends CommandError {
  constructor(readonly step: string, message: string, code = 1) {
    super(message, code);
  }
}

const ANSI = /\x1b\[[0-9;]*m/g;
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Run init in `cwd`, printing each step through `log` as it finishes. Never throws. */
export async function init(args: string[], cwd: string, log: (line: string) => void): Promise<InitResult> {
  let step = 'detect';
  try {
    const options = parseArgs(args, cwd);
    const project = detect(options.dir);
    log(`project: ${KIND_NAMES[project.kind]}${project.react ? ' (React)' : ''}${project.kind === 'plain' ? '' : `, ${project.manager}`}`);
    const did: boolean[] = [];
    const report = (name: string, done: boolean, text: string) => {
      did.push(done);
      log(`${done ? '✓' : '-'} ${name.padEnd(9)} ${text}`);
    };
    step = 'install';
    const installed = project.kind === 'plain' ? vendor(project) : install(project, options.spec);
    report('install', installed.done, installed.text);
    step = 'wire';
    const wired = project.kind === 'vite' ? wireVite(project) : project.kind === 'next' ? wireNext(project) : wirePlain(project);
    report('wire', wired.done, wired.text);
    step = 'folder';
    const folder = makeFolder(project);
    report('folder', folder.done, folder.text);
    if (options.skill) {
      step = 'skill';
      const skill = installProjectSkill(project.dir);
      report('skill', skill.done, skill.text);
    }
    if (!did.some(Boolean)) log('already set up: nothing changed');
    if (options.start) {
      step = 'workbench';
      const url = await checkWorkbench(project);
      log(`✓ workbench ${url} opens`);
    }
    log(`done: start it with \`${devCommand(project, options.spec)}\` and open the printed Workbench URL ending in /__dialstudio (avoid the bare /)`);
    return { code: 0, err: '' };
  } catch (error) {
    const at = error instanceof StepError ? error.step : step;
    const code = error instanceof StepError ? error.code : 1;
    return { code, err: `error: init stopped at ${at}: ${message(error)}\n` };
  }
}

function parseArgs(args: string[], cwd: string) {
  let dir: string | undefined;
  let spec = 'mallestudio';
  let start = true;
  let skill = true;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--no-start') start = false;
    else if (arg === '--no-skill') skill = false;
    else if (arg === '--package') {
      const value = args[++i];
      if (!value) throw new StepError('detect', '--package needs a value', 2);
      spec = /^[./~]|^[A-Za-z]:[\\/]/.test(value) && fs.existsSync(path.resolve(cwd, value)) ? path.resolve(cwd, value) : value;
    } else if (!arg.startsWith('-') && dir === undefined) dir = arg;
    else throw new StepError('detect', `unknown argument ${arg} (mallestudio --help lists init's options)`, 2);
  }
  const resolved = path.resolve(cwd, dir ?? '.');
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) throw new StepError('detect', `no folder ${resolved}`);
  return { dir: resolved, spec, start, skill };
}

export function dependencies(pkg: Record<string, any> | null): Record<string, string> {
  return { ...pkg?.devDependencies, ...pkg?.dependencies };
}

/** Bundlers init does not set up: a project with one of them and an index.html is not a site without a bundler. */
const OTHER_BUNDLERS = ['webpack', '@rspack/core', 'parcel', 'react-scripts', 'astro', '@sveltejs/kit', 'nuxt', '@remix-run/dev', 'esbuild', 'rollup'];

export function detect(dir: string, checkLegacy = true): Project {
  const pkgFile = path.join(dir, 'package.json');
  let pkg: Record<string, any> | null = null;
  if (fs.existsSync(pkgFile)) {
    try {
      pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    } catch (error) {
      throw new StepError('detect', `package.json is not valid JSON: ${message(error)}`);
    }
  }
  const deps = dependencies(pkg);
  if (deps.dialkit) throw new StepError('detect', 'this project uses DialKit: move it with `mallestudio migrate` instead');
  const other = OTHER_BUNDLERS.find((name) => deps[name]);
  if (!deps.next && !deps.vite && other) {
    throw new StepError('detect', `this project builds with ${other}; init sets up Vite, Next.js and sites without a bundler: add the plugin by hand (README, Quick start)`);
  }
  const kind: Kind | null = deps.next ? 'next'
    : deps.vite || findConfig(dir, 'vite') ? 'vite'
    : fs.existsSync(path.join(dir, 'index.html')) ? 'plain'
    : null;
  if (!kind) throw new StepError('detect', `${dir} is not a Vite or Next.js project and has no index.html`);
  // Older projects already have the plugin. Adding another binding would break their config.
  const config = kind === 'plain' ? null : findConfig(dir, kind);
  if (checkLegacy && config && /['"]dialstudio\/(vite|next)['"]/.test(fs.readFileSync(config, 'utf8'))) {
    throw new StepError('detect', `replace the old package imports with mallestudio in ${path.basename(config)} and your app, then run init again. Keep dialstudio/ for project data`);
  }
  const manager = fs.existsSync(path.join(dir, 'pnpm-lock.yaml')) ? 'pnpm'
    : fs.existsSync(path.join(dir, 'yarn.lock')) ? 'yarn'
    : fs.existsSync(path.join(dir, 'bun.lockb')) || fs.existsSync(path.join(dir, 'bun.lock')) ? 'bun'
    : 'npm';
  return { dir, kind, react: Boolean(deps.react), manager, pkg };
}

type StepResult = { done: boolean; text: string };

function install(project: Project, spec: string): StepResult {
  const deps = dependencies(project.pkg);
  const wanted = [deps.mallestudio ? null : spec, project.react && !deps.motion ? 'motion' : null].filter((s): s is string => Boolean(s));
  if (!wanted.length) return { done: false, text: `already in package.json: mallestudio${project.react ? ', motion' : ''}` };
  const verb = project.manager === 'npm' ? 'install' : 'add';
  const result = spawnSync(project.manager, [verb, ...wanted], { cwd: project.dir, encoding: 'utf8', shell: process.platform === 'win32' });
  if (result.error) throw new StepError('install', `could not run ${project.manager}: ${result.error.message}`);
  if (result.status !== 0) {
    throw new StepError('install', `\`${project.manager} ${verb} ${wanted.join(' ')}\` failed:\n${tail(`${result.stdout}${result.stderr}`)}`);
  }
  return { done: true, text: `${project.manager} ${verb} ${wanted.join(' ')}` };
}

/** This package's dist/ folder: the CLI is dist/writer/cli.js. */
function distDir(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

function vendor(project: Project): StepResult {
  const target = path.join(project.dir, VENDOR_DIR);
  let changed = false;
  for (const [from, to] of VENDOR_FILES) {
    const source = path.join(distDir(), from);
    if (!fs.existsSync(source)) throw new StepError('install', `the package has no ${from}`);
    const file = path.join(target, to);
    const text = fs.readFileSync(source);
    if (fs.existsSync(file) && fs.readFileSync(file).equals(text)) continue;
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(file, text);
    changed = true;
  }
  return changed ? { done: true, text: `copied the browser build into ${VENDOR_DIR}/` } : { done: false, text: `${VENDOR_DIR}/ is up to date` };
}

function wirePlain(project: Project): StepResult {
  const file = path.join(project.dir, 'index.html');
  const html = fs.readFileSync(file, 'utf8');
  // Update the two local URLs written by the previous installer without touching CDN URLs.
  const updated = html.replace(/(\b(?:src|href)=["'])vendor\/dialstudio\/(?=(?:browser\.global\.js|styles\.css)["'])/gi, `$1${VENDOR_DIR}/`);
  if (updated !== html && /browser\.global\.js/.test(updated)) {
    fs.writeFileSync(file, updated);
    return { done: true, text: `updated index.html to load ${VENDOR_DIR}/` };
  }
  // Any copy of the browser build (vendored here, from node_modules, from a CDN) counts: a second one would be a duplicate.
  if (/browser\.global\.js/.test(html)) return { done: false, text: 'index.html already loads Dialstudio' };
  const end = /<\/head>/i.exec(html);
  if (!end) throw new StepError('wire', 'index.html has no </head> to put the script tags in');
  // Before the head's first script, so a script that uses the DialKit global finds it; else at the end of the head.
  const script = /([ \t]*)<script\b/i.exec(html.slice(0, end.index));
  const head = script ?? /([ \t]*)<\/head>/i.exec(html)!;
  const indent = script ? head[1] : `${head[1]}  `;
  const tags = `${indent}<link rel="stylesheet" href="${VENDOR_DIR}/styles.css">\n${indent}<script src="${VENDOR_DIR}/browser.global.js"></script>\n`;
  fs.writeFileSync(file, html.slice(0, head.index) + tags + html.slice(head.index));
  return { done: true, text: 'index.html loads the browser build (in <head>, before the page\'s scripts)' };
}

type N = { type: string; start: number; end: number; [key: string]: any };

function parseConfig(file: string, text: string, step: string): N {
  const ext = path.extname(file);
  const plugins: any[] = /ts$/.test(ext) ? ['typescript'] : ['jsx'];
  try {
    return (parse(text, { sourceType: 'unambiguous', plugins }) as unknown as { program: N }).program;
  } catch (error) {
    throw new StepError(step, `could not read ${path.basename(file)}: ${message(error)}`);
  }
}

/** The config's exported value: `export default <x>` or `module.exports = <x>`. */
export function exported(program: N): { node: N; esm: boolean } | null {
  for (const statement of program.body as N[]) {
    if (statement.type === 'ExportDefaultDeclaration') return { node: statement.declaration, esm: true };
    if (statement.type === 'ExpressionStatement' && statement.expression.type === 'AssignmentExpression') {
      const left = statement.expression.left;
      if (left.type === 'MemberExpression' && left.object.name === 'module' && (left.property.name === 'exports' || left.property.value === 'exports')) {
        return { node: statement.expression.right, esm: false };
      }
    }
  }
  return null;
}

/** Where an import (or require) line goes: after the last import or require at the top, else at the start. */
function importLine(program: N, line: string, s: MagicString) {
  let after = -1;
  for (const statement of program.body as N[]) {
    const isRequire = statement.type === 'VariableDeclaration' && statement.declarations.some((d: N) => d.init?.type === 'CallExpression' && d.init.callee.name === 'require');
    if (statement.type === 'ImportDeclaration' || isRequire) after = statement.end;
  }
  // Babel keeps a leading 'use strict' in directives, not body: the line goes after it.
  const directives = program.directives as N[] | undefined;
  if (after === -1 && directives?.length) after = directives[directives.length - 1].end;
  if (after === -1) s.prepend(`${line}\n\n`);
  else s.appendLeft(after, `\n${line}`);
}

/** The variable a name refers to at the top level: `const config = {…}` gives its object. */
function resolveName(program: N, name: string): N | null {
  for (const statement of program.body as N[]) {
    const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (declaration?.type !== 'VariableDeclaration') continue;
    for (const d of declaration.declarations as N[]) if (d.id.type === 'Identifier' && d.id.name === name && d.init) return d.init;
  }
  return null;
}

/** The config object inside Vite's export: a literal, `defineConfig(<obj>)`, a function returning one, a variable. */
export function viteObject(program: N, node: N | null, depth = 0): N | null {
  if (!node || depth > 4) return null;
  if (node.type === 'TSAsExpression' || node.type === 'TSSatisfiesExpression' || node.type === 'ParenthesizedExpression') return viteObject(program, node.expression, depth + 1);
  if (node.type === 'ObjectExpression') return node;
  if (node.type === 'Identifier') return viteObject(program, resolveName(program, node.name), depth + 1);
  if (node.type === 'CallExpression' && node.arguments.length === 1) return viteObject(program, node.arguments[0], depth + 1);
  if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression' || node.type === 'FunctionDeclaration') {
    if (node.body.type !== 'BlockStatement') return viteObject(program, node.body, depth + 1);
    const returns = (node.body.body as N[]).filter((statement) => statement.type === 'ReturnStatement');
    return returns.length === 1 ? viteObject(program, returns[0].argument, depth + 1) : null;
  }
  return null;
}

function wireVite(project: Project): StepResult {
  const file = findConfig(project.dir, 'vite');
  if (!file) {
    const created = path.join(project.dir, project.pkg?.type === 'module' ? 'vite.config.js' : 'vite.config.mjs');
    // A React project keeps Fast Refresh when it has the React plugin installed.
    const react = Boolean(dependencies(project.pkg)['@vitejs/plugin-react']);
    fs.writeFileSync(created, `import { defineConfig } from 'vite';\n${react ? `import react from '@vitejs/plugin-react';\n` : ''}import { dialkit } from 'mallestudio/vite';\n\nexport default defineConfig({\n  plugins: [${react ? 'react(), ' : ''}dialkit()],\n});\n`);
    return { done: true, text: `created ${path.basename(created)} with dialkit()` };
  }
  const name = path.basename(file);
  const text = fs.readFileSync(file, 'utf8');
  if (/['"]mallestudio\/vite['"]/.test(text)) return { done: false, text: `${name} already uses dialkit()` };
  const program = parseConfig(file, text, 'wire');
  const target = exported(program);
  const object = viteObject(program, target?.node ?? null);
  const byHand = `add \`dialkit()\` from 'mallestudio/vite' to the plugins in ${name} by hand, then run init again`;
  if (!target || !object) throw new StepError('wire', `could not find the config object in ${name}; ${byHand}`);
  const s = new MagicString(text);
  const plugins = (object.properties as N[]).find((p) => p.type === 'ObjectProperty' && !p.computed && (p.key.name ?? p.key.value) === 'plugins');
  if (plugins) {
    const list = plugins.value;
    if (list.type !== 'ArrayExpression') throw new StepError('wire', `the plugins in ${name} are not a list; ${byHand}`);
    const elements = (list.elements as (N | null)[]).filter((e): e is N => Boolean(e));
    if (elements.length) s.appendLeft(elements[elements.length - 1].end, ', dialkit()');
    else s.appendLeft(list.start + 1, 'dialkit()');
  } else {
    const first = (object.properties as N[])[0];
    if (first) {
      const lineStart = text.lastIndexOf('\n', first.start) + 1;
      const indent = /^[ \t]*/.exec(text.slice(lineStart))![0];
      const sameLine = text.slice(lineStart, first.start).trim() !== '';
      s.appendLeft(first.start, sameLine ? 'plugins: [dialkit()], ' : `plugins: [dialkit()],\n${indent}`);
    } else s.appendLeft(object.start + 1, ' plugins: [dialkit()] ');
  }
  const esm = target.esm || (program.body as N[]).some((statement) => statement.type === 'ImportDeclaration');
  importLine(program, esm ? `import { dialkit } from 'mallestudio/vite';` : `const { dialkit } = require('mallestudio/vite');`, s);
  fs.writeFileSync(file, s.toString());
  return { done: true, text: `added dialkit() to the plugins in ${name}` };
}

function wireNext(project: Project): StepResult {
  const file = findConfig(project.dir, 'next');
  if (!file) {
    const created = path.join(project.dir, 'next.config.mjs');
    fs.writeFileSync(created, `import { withDialKit } from 'mallestudio/next';\n\n/** @type {import('next').NextConfig} */\nconst nextConfig = {};\n\nexport default withDialKit(nextConfig);\n`);
    return { done: true, text: `created ${path.basename(created)} with withDialKit` };
  }
  const name = path.basename(file);
  const text = fs.readFileSync(file, 'utf8');
  if (/['"]mallestudio\/next['"]/.test(text)) return { done: false, text: `${name} already uses withDialKit` };
  const program = parseConfig(file, text, 'wire');
  const target = exported(program);
  if (!target || target.node.type === 'ClassDeclaration') {
    throw new StepError('wire', `could not find the exported config in ${name}; wrap it in \`withDialKit(…)\` from 'mallestudio/next' by hand, then run init again`);
  }
  const s = new MagicString(text);
  s.appendLeft(target.node.start, 'withDialKit(');
  s.appendRight(target.node.end, ')');
  // A default-exported function declaration becomes an expression; it needs a semicolon after the call.
  if (target.node.type === 'FunctionDeclaration') s.appendRight(target.node.end, ';');
  importLine(program, target.esm ? `import { withDialKit } from 'mallestudio/next';` : `const { withDialKit } = require('mallestudio/next');`, s);
  fs.writeFileSync(file, s.toString());
  return { done: true, text: `wrapped the config in ${name} in withDialKit(…)` };
}

function makeFolder(project: Project): StepResult {
  const dir = path.join(project.dir, STUDIO_DIR, 'works', DEFAULT_WORK);
  if (fs.existsSync(dir)) return { done: false, text: `${STUDIO_DIR}/ is there` };
  fs.mkdirSync(dir, { recursive: true });
  // Git keeps no empty folder; the Subject files arrive with the first page load.
  fs.writeFileSync(path.join(dir, '.gitkeep'), '');
  return { done: true, text: `created ${STUDIO_DIR}/works/${DEFAULT_WORK}/ for the Subject files` };
}

function devCommand(project: Project, spec: string): string {
  // Before the package is on npm, npx needs the same spec init installed from.
  if (project.kind === 'plain') return spec === 'mallestudio' ? 'npx mallestudio serve' : `npx --package ${spec} mallestudio serve`;
  const run = project.manager === 'npm' ? 'npm run' : project.manager;
  if (project.pkg?.scripts?.dev) return `${run} dev`;
  return project.kind === 'vite' ? 'npx vite' : 'npx next dev';
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

function tail(text: string, lines = 12): string {
  return text.replace(ANSI, '').trimEnd().split('\n').slice(-lines).map((line) => `  ${line}`).join('\n');
}

/** The dev server command for the check, on a port of its own. */
function startCommand(project: Project, port: number): { command: string; args: string[] } {
  const local = (name: string) => {
    const bin = path.join(project.dir, 'node_modules', '.bin', process.platform === 'win32' ? `${name}.cmd` : name);
    if (!fs.existsSync(bin)) throw new StepError('workbench', `${name} is not installed in node_modules; install the project's dependencies, then run init again`);
    return bin;
  };
  if (project.kind === 'vite') return { command: local('vite'), args: ['--port', String(port), '--strictPort'] };
  if (project.kind === 'next') return { command: local('next'), args: ['dev', '--port', String(port)] };
  return { command: process.execPath, args: [path.join(distDir(), 'writer', 'cli.js'), 'serve', project.dir, '--port', String(port)] };
}

async function fetchText(url: string, what: string, timeout: number): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: { accept: 'text/html,*/*' } });
  } catch (error) {
    throw new StepError('workbench', `${what} (${url}) did not answer: ${message(error)}`);
  }
  const body = await response.text();
  if (!response.ok) throw new StepError('workbench', `${what} (${url}) answered ${response.status}`);
  return body;
}

function stop(child: ChildProcess): Promise<void> {
  // No pid: the server never started (spawn failed), so there is nothing to stop and no exit event will come.
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const kill = (signal: NodeJS.Signals) => {
      try {
        // The whole process group: `next dev` runs its server in a child process.
        if (process.platform === 'win32') child.kill(signal);
        else process.kill(-child.pid!, signal);
      } catch {
        // already gone
      }
    };
    const hard = setTimeout(() => kill('SIGKILL'), 5000);
    child.once('exit', () => {
      clearTimeout(hard);
      resolve();
    });
    kill('SIGTERM');
  });
}

/** Start the dev server, check the workbench, its script and the page answer, stop the server. The workbench's address. */
async function checkWorkbench(project: Project): Promise<string> {
  const port = await freePort();
  const { command, args } = startCommand(project, port);
  const child = spawn(command, args, {
    cwd: project.dir,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
    // No browser window, no telemetry: this run is only a check.
    env: { ...process.env, BROWSER: 'none', NEXT_TELEMETRY_DISABLED: '1' },
  });
  let output = '';
  // The server is in a process group of its own: Ctrl-C on init must stop it too.
  const interrupt = (signal: NodeJS.Signals) => {
    void stop(child).then(() => process.kill(process.pid, signal));
  };
  const handlers = (['SIGINT', 'SIGTERM', 'SIGHUP'] as const).map((signal) => {
    const handler = () => {
      for (const [name, fn] of handlers) process.off(name, fn);
      interrupt(signal);
    };
    process.once(signal, handler);
    return [signal, handler] as const;
  });
  try {
    const url = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new StepError('workbench', `the dev server printed no Workbench address within ${START_TIMEOUT_MS / 1000} s:\n${tail(output)}`)), START_TIMEOUT_MS);
      const read = (chunk: Buffer) => {
        output += chunk;
        const match = /Workbench:\s+(https?:\/\/\S+)/.exec(output.replace(ANSI, ''));
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      };
      child.stdout!.on('data', read);
      child.stderr!.on('data', read);
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(new StepError('workbench', `could not start the dev server: ${error.message}`));
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        reject(new StepError('workbench', `the dev server exited (${code ?? 'signal'}) before printing a Workbench address:\n${tail(output)}`));
      });
    });
    const host = await fetchText(url, 'the workbench', 30_000);
    const script = /<script type="module" src="([^"]+)"/.exec(host)?.[1];
    if (!script || !script.endsWith(WORKBENCH_SCRIPT)) throw new StepError('workbench', `${url} is not the workbench page`);
    await fetchText(new URL(script.replace(/&amp;/g, '&'), url).href, 'the workbench script', 30_000);
    // The page the stage shows, at the dev server's base; Next.js compiles it on this first request.
    await fetchText(new URL('./', url).href, 'the page', START_TIMEOUT_MS);
    return url;
  } finally {
    for (const [name, fn] of handlers) process.off(name, fn);
    await stop(child);
  }
}
