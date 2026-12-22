import fs from 'node:fs';
import path from 'node:path';
import { children, evalStatic, keyName, lineOf, lookupBinding, parseModule, unwrap, type Mod, type N } from '../source/module';
import { isMarkup } from '../source/sfc';
import { exported, viteObject } from './init';

type Report = (id: string, file: string, line: number, message: string, warn?: boolean) => void;

function resolve(mod: Mod, node: N | null, depth = 0): N | null {
  const value = unwrap(node);
  if (value?.type !== 'Identifier' || depth > 5) return value;
  const init = lookupBinding(mod, value)?.init;
  return init ? resolve(mod, init, depth + 1) : value;
}

function property(node: N | null, key: string): N | null {
  return node?.properties?.find((p: N) => keyName(p) === key)?.value ?? null;
}

// Check the exported configuration, not just an import or an unused call.
export function wiredConfig(file: string, kind: 'vite' | 'next'): boolean {
  const mod = parseModule(file, fs.readFileSync(file, 'utf8'));
  const program = mod.ast.program;
  const target = exported(program)?.node;
  if (!target) return false;
  const name = kind === 'vite' ? 'dialkit' : 'withDialKit';
  const entry = 'mallestudio/' + kind;
  const names = new Set<string>();
  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration' && statement.source.value === entry && statement.importKind !== 'type') {
      for (const spec of statement.specifiers) if (spec.imported?.name === name && spec.importKind !== 'type') names.add(spec.local.name);
    }
    if (statement.type === 'VariableDeclaration') for (const { id, init } of statement.declarations) {
      if (init?.callee?.name === 'require' && init.arguments[0]?.value === entry) {
        const local = property(id, name);
        if (local) names.add(local.name);
      }
    }
  }
  const callsPlugin = (node: N) => {
    const call = resolve(mod, node);
    return call?.type === 'CallExpression' && names.has(call.callee.name);
  };
  if (kind === 'next') return callsPlugin(target);
  const plugins = resolve(mod, property(viteObject(program, target), 'plugins'));
  return plugins?.type === 'ArrayExpression' && plugins.elements.some((n: N | null) => n && callsPlugin(n));
}

function scripts(file: string, text: string, data: boolean, report: Report) {
  const mod = parseModule(file, text);
  function visit(node: N) {
    const call = node.type === 'CallExpression';
    const source = node.source ?? (call && (node.callee.type === 'Import' || node.callee.name === 'require') && node.arguments[0]);
    if (typeof source?.value === 'string' && /^dialstudio(?:\/|$)/.test(source.value)) {
      report('legacy-import', file, source.loc.start.line, 'Replace the dialstudio package with mallestudio. Keep dialstudio/ for data.');
    }
    let mode: N | null = null;
    if (call && (node.callee.property?.name ?? lookupBinding(mod, node.callee)?.imported ?? node.callee.name) === 'createDialRoot') {
      mode = property(resolve(mod, node.arguments[0]), 'mode');
    }
    if (node.type === 'JSXOpeningElement' && (node.name.property?.name ?? mod.dialkitImports.get(node.name.name)?.imported ?? node.name.name) === 'DialRoot') {
      const value = node.attributes.find((a: N) => a.name?.name === 'mode')?.value;
      mode = value?.expression ?? value;
    }
    if (mode && evalStatic(null, mod, mode) === 'inline') {
      report('inline-root', file, mode.loc.start.line, 'Remove the custom sidebar and inline mode. Open /__dialstudio for the host sidebar.');
    }
    if ((node.type === 'StringLiteral' || node.type === 'TemplateElement') && /data-dialstudio-(preview|stage)\b/.test(node.value.raw ?? node.value)) {
      report('private-frame', file, node.loc.start.line, 'Replace private frame attributes with isInWorkbench() or DialKit.isInWorkbench().');
    }
    if (data && node.type === 'Identifier' && node.name === 'localStorage') {
      report('storage', file, node.loc.start.line, 'Remove any localStorage tuning fallback. It can mask values in dialstudio/ and split edits between two stores.', true);
    }
    for (const child of children(node, true)) visit(child);
  }
  visit(mod.ast);
}

function styles(file: string, text: string, report: Report) {
  const blank = (part: string) => part.replace(/[^\n]/g, ' ');
  const source = isMarkup(file) ? text.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/gi, blank) : text;
  const css = source.replace(/\/\*[\s\S]*?\*\//g, blank);
  for (const match of css.matchAll(/@import\s*(?:url\(\s*)?["']?dialstudio(?:\/|["'])/gi)) {
    report('legacy-import', file, lineOf(text, match.index!), 'Replace the dialstudio stylesheet import with mallestudio/styles.css.');
  }
  for (const match of css.matchAll(/\.dialkit-panel-toolbar\b[^{}]*\{[^{}]*?(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?![.\d]))/gi)) {
    report('toolbar', file, lineOf(text, match.index!), 'Remove the rule hiding .dialkit-panel-toolbar so the host tools remain visible.');
  }
  for (const match of css.matchAll(/--dial-slate-[\w-]+\s*:/g)) {
    report('palette', file, lineOf(text, match.index!), 'Remove the --dial-slate-* override. Use page-owned color tokens.');
  }
}

// The previous installer left its bundle behind when init switched the HTML
// URLs. Diagnose references to that bundle, not its own palette declarations.
const bundles = new Set(['mallestudio', 'dialstudio'].map(name => path.join('vendor', name)));
const ignored = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'storybook-static']);

export function inspectSources(root: string, data: boolean, report: Report, dir = '') {
  for (const item of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const file = path.join(dir, item.name);
    if (item.name.startsWith('.') || ignored.has(item.name) || file === 'dialstudio' || bundles.has(file)) continue;
    if (item.isDirectory()) {
      inspectSources(root, data, report, file);
      continue;
    }
    if (!item.isFile() || !/\.(?:[mc]?[jt]sx?|html?|vue|svelte|s?css|less)$/i.test(file)) continue;
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    if (/\.(?:s?css|less)$/i.test(file) || isMarkup(file)) styles(file, text, report);
    if (!/DialRoot|dialstudio|localStorage/.test(text) || /\.(?:s?css|less)$/i.test(file)) continue;
    try {
      scripts(file, text, data, report);
    } catch (error) {
      report('source', file, (error as { loc?: { line: number } }).loc?.line ?? 1, 'Cannot inspect source. Check syntax: ' + String(error));
    }
  }
}
