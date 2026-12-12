// The source side of `dialstudio migrate` (issue #32): where a DialKit project declares its panels and reads their
// values, and the edits that make that code Dialstudio's. Only what can be read off the code for certain is changed;
// everything else becomes a line of the report.
//
//   - imports of `dialkit` and its entries become `dialstudio`'s;
//   - a panel declared with a literal config (inline, or a const in the same file) gets a flat config with English
//     keys, in the order DialKit showed them; reads of its values (`v.外形.圆角`, through `const shape = v.外形`
//     too) are rewritten to the new keys;
//   - the name becomes the Subject's English label, the id its key, and `persist` goes (the Subject file keeps the
//     values now, docs/adr/0002);
//   - a playback button leaves the config, and the page gets the title bar's replay (`usePlaybarReplay`), calling the
//     handler the button called.
import fs from 'node:fs';
import path from 'node:path';
import MagicString from 'magic-string';
import { children, keyName, lineOf, lookupBinding, memberPathOf, parseModule, refIndex, unwrap, type Binding, type Mod, type N } from '../../source/module';
import { KEY } from './plan';

/** The entries Dialstudio has under the same name. */
const ENTRIES = new Set(['', '/styles.css', '/vanilla', '/vanilla/styles.css', '/store', '/timeline']);
const DECLARE = new Set(['useDialKit', 'useDialKitController', 'createDialKit', 'createDialKitController']);
const SOURCE_FILE = /\.((m|c)?(j|t)sx?|html?)$/;
const CONFIG_FILE = /^(next|vite)\.config\.[cm]?[jt]s$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'dialstudio', 'storybook-static']);

/** One place the code declares a panel. */
export type Site = {
  mod: Mod;
  call: N;
  callee: string;
  /** The `id` option, when the code gives it as a literal. */
  id: string | null;
  /** The `id` option built at run time from a template (`state-${id}`): what it starts and ends with. */
  idPattern: { prefix: string; suffix: string } | null;
  name: string | null;
  /** The config object when it is a literal (inline, or a const of the same file); null when built at run time. */
  config: N | null;
  /** The const holding the config, when it is not written inline. */
  configBinding: Binding | null;
  options: N | null;
  /** The variable holding the result (`const v = useDialKit(...)`), when there is one. */
  result: Binding | null;
  line: number;
  /** Called on the browser build's global (`DialKit.createDialKit(...)`), not on an import. */
  global: boolean;
};

/** A `<script src>` or stylesheet `<link href>` of a page that loads a DialKit build. */
export type BuildTag = {
  kind: 'script' | 'style';
  line: number;
  /** The attribute value's offsets in the page. */
  start: number;
  end: number;
  /** The copy kept in the project (a folder named dialkit, or a file named dialkit…); null for the installed package. */
  copy: string | null;
  /** Where Dialstudio's build goes, beside the copy (`…/vendor/dialstudio/browser.global.js`), and its URL. */
  target: string | null;
  next: string | null;
};

/** The file of Dialstudio's vanilla build a tag of this kind loads. */
export function buildFile(kind: BuildTag['kind']): string {
  return kind === 'script' ? 'browser.global.js' : 'styles.css';
}

/** An HTML page that loads a DialKit build kept in the project. */
export type Page = {
  file: string;
  text: string;
  tags: BuildTag[];
  /** The page's own scripts and the modules they import (files of the project), which declare panels for it too. */
  scripts: string[];
};

/** A read of a value off a site's result: `v.外形.圆角` is `{ path: '外形.圆角', node }`, `node` the outer member. */
export type Read = { path: string; node: N; via: N; alias?: Binding; /** `{ 显示 }`: the read is a shorthand property's value. */ shorthand?: boolean };

export type Scan = {
  mods: Mod[];
  /** Local stubs that would bypass Dialstudio's production entry if the alias followed the package rename. */
  aliases: Map<Mod, Alias[]>;
  sites: Site[];
  /**
   * Code that names DialKit and that the command does not change, for the report: a string such as a localStorage
   * key (`"dialkit:card"`) or a module path, or a vendored copy of DialKit. Comments do not count.
   */
  mentions: { file: string; line: number; text: string }[];
  /** Strings that name a `dialkit:` localStorage key: code reading the values DialKit kept in the browser. */
  /** `open`: the start of keys, their end built at run time (`dialkit:state-${id}`) or matched (`'dialkit:state-'`). */
  storage: { file: string; line: number; key: string; op: 'reads' | 'writes' | 'removes'; open?: boolean }[];
  pages: Page[];
  /** Copies of DialKit's build kept in the project: a folder named dialkit, or a file named dialkit…. */
  copies: string[];
  /** Symbolic links to files or folders outside the project that use DialKit: not read, not changed. */
  links: { file: string; target: string; text: string }[];
};

/** Every source file of the project (not node_modules, build output, dot-folders or symbolic links). */
function sourceFiles(root: string, links: string[] = [], pattern: RegExp = SOURCE_FILE): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        links.push(file);
        continue;
      }
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(file);
      } else if (entry.isFile() && pattern.test(entry.name) && !/\.d\.(m|c)?ts$/.test(entry.name)) out.push(file);
    }
  };
  walk(root);
  return out.sort();
}

function dialkitSource(source: unknown): string | null {
  if (typeof source !== 'string') return null;
  const m = /^dialkit(\/.*)?$/.exec(source);
  return m ? m[1] ?? '' : null;
}

type Alias = { key: N; target: N; description: string; edit: TextEdit | null };
type AliasEntry = { name: string; key: N; target: N; removable: N | null };

/** Only in the bundler's alias table. An array entry with a custom resolver or a spread can run code. */
function aliasEntries(table: N, vite: boolean): AliasEntry[] {
  const entries: AliasEntry[] = [];
  if (table.type === 'ObjectExpression') {
    for (const prop of table.properties as N[]) {
      const name = keyName(prop);
      if (prop.type === 'ObjectProperty' && name) entries.push({ name, key: prop.key, target: unwrap(prop.value)!, removable: prop });
    }
  }
  if (vite && table.type === 'ArrayExpression') {
    for (const entry of table.elements as N[]) {
      if (entry?.type !== 'ObjectExpression') continue;
      const props = entry.properties as N[];
      const key = unwrap(props.find((p) => keyName(p) === 'find')?.value);
      const target = unwrap(props.find((p) => keyName(p) === 'replacement')?.value);
      if (!key || !target) continue;
      if (key.type === 'StringLiteral') entries.push({ name: key.value, key, target, removable: props.length === 2 ? entry : null });
      // An anchored literal such as /^dialkit\/styles\.css$/. Never run a config's regular expression.
      if (key.type === 'RegExpLiteral' && !key.flags && /^\^[\w-]+(?:\\[./][\w-]+)*\$$/.test(key.pattern)) {
        entries.push({ name: key.pattern.slice(1, -1).replace(/\\/g, ''), key, target, removable: null });
      }
    }
  }
  return entries;
}

/** Only a literal path to a file of this project is safe to remove from the alias table. */
function localStub(root: string, file: string, target: N): boolean {
  if (target.type !== 'StringLiteral' || (!/^\.{1,2}\//.test(target.value) && !path.isAbsolute(target.value))) return false;
  const local = (base: string, name: string) => {
    const rel = path.relative(base, name);
    return !rel.startsWith('..') && !path.isAbsolute(rel) && !rel.split(path.sep).includes('node_modules');
  };
  const name = path.resolve(path.dirname(file), target.value);
  if (!local(root, name)) return false;
  try {
    return local(fs.realpathSync(root), fs.realpathSync(name)) && fs.statSync(name).isFile();
  } catch {
    return false;
  }
}

/** Remove only the entry and its own comma. Keep comments and the condition that selects the alias table. */
function removeAlias(text: string, entry: N): TextEdit | null {
  const end = afterComma(text, entry.end);
  if (end === entry.end && !/^\s*[}\]]/.test(text.slice(end))) return null;
  const newline = /^[ \t]*\r?\n/.exec(text.slice(end));
  const start = lineStartIfOwnLine(text, entry.start);
  if (newline && start !== entry.start) return { start, end: end + newline[0].length, text: '' };
  return { start: entry.start, end, text: '' };
}

function configAliases(root: string, mod: Mod): Alias[] {
  const config = CONFIG_FILE.exec(path.basename(mod.file));
  if (!config) return [];
  const vite = config[1] === 'vite';
  const [section, field] = vite ? ['resolve', 'alias'] : ['turbopack', 'resolveAlias'];
  const out: Alias[] = [];
  const alias = ({ name, key, target, removable }: AliasEntry, entries: AliasEntry[]) => {
    const sub = dialkitSource(name);
    if (sub === null) return;
    const to = mod.text.slice(target.start, target.end).replace(/\s+/g, ' ');
    const label = `alias for ${name} to ${to}`;
    const existing = entries.find((other) => other.name === 'dialstudio' || other.name === `dialstudio${sub}`);
    const edit = removable && !existing && ENTRIES.has(sub) && localStub(root, mod.file, target) ? removeAlias(mod.text, removable) : null;
    let description: string;
    if (!ENTRIES.has(sub)) description = `${label} has no matching entry in dialstudio. Replace those imports with dialstudio or dialstudio/vanilla before removing the alias`;
    else if (existing) description = `${label} was left in place. Check the existing alias for ${existing.name}, then remove the old alias and let dialstudio${sub} resolve directly`;
    else if (edit) description = `${label} so imports use dialstudio${sub} directly`;
    else description = `${label} was left in place. After moving the imports, remove this alias and let dialstudio${sub} resolve directly`;
    out.push({ key, target, description, edit });
  };
  const table = (value: N) => {
    const node = unwrap(value);
    if (!node) return;
    if (node.type === 'ConditionalExpression') {
      table(node.consequent);
      table(node.alternate);
      return;
    }
    const entries = aliasEntries(node, vite);
    for (const entry of entries) alias(entry, entries);
  };
  const visit = (n: N, webpack?: N) => {
    // Next's webpack hook can mutate the incoming aliases. Report assignments without dropping their effects.
    if (!vite && keyName(n) === 'webpack') {
      const hook = n.type === 'ObjectMethod' ? n : unwrap(n.value);
      webpack = hook?.params?.[0];
    }
    if (webpack?.type === 'Identifier' && n.type === 'AssignmentExpression' && n.operator === '=') {
      let base = n.left;
      while (base.type === 'MemberExpression') base = base.object;
      if (base.type === 'Identifier' && lookupBinding(mod, base)?.id === webpack) {
        const keys = memberPathOf(mod, base);
        if (keys.length === 3 && keys[0] === 'resolve' && keys[1] === 'alias') {
          alias({ name: keys[2], key: n.left.property, target: n.right, removable: null }, []);
        }
      }
    }
    if (n.type === 'ObjectProperty' && keyName(n) === section) {
      const options = unwrap(n.value);
      if (options?.type === 'ObjectExpression') {
        for (const prop of options.properties as N[]) if (prop.type === 'ObjectProperty' && keyName(prop) === field) table(prop.value);
      }
    }
    for (const c of children(n)) visit(c, webpack);
  };
  visit(mod.ast.program);
  return out;
}

export function scan(root: string): Scan {
  const mods: Mod[] = [];
  const aliases: Scan['aliases'] = new Map();
  const sites: Site[] = [];
  const mentions: Scan['mentions'] = [];
  const storage: Scan['storage'] = [];
  const pages: Page[] = [];
  const copies = new Set<string>();
  const linked: string[] = [];
  for (const file of sourceFiles(root, linked)) {
    const text = fs.readFileSync(file, 'utf8');
    if (!/dialkit/i.test(text)) continue;
    const copy = copyOf(file);
    // A build (plain script) in a dialkit folder is a copy; the project's own modules there are code like any other.
    if (copy && /\.(c|m)?js$/i.test(file) && !/\bfrom\s*['"]dialkit|\brequire\(\s*['"]dialkit/.test(text)) {
      copies.add(copy);
      continue;
    }
    if (/\.html?$/i.test(file)) {
      const page = buildTags(root, file, text);
      if (page.tags.length) pages.push(page);
    }
    let mod: Mod;
    try {
      mod = parseModule(file, text);
    } catch (error) {
      if (CONFIG_FILE.test(path.basename(file))) {
        const line = (error as { loc?: { line: number } }).loc?.line ?? 0;
        mentions.push({ file, line, text: 'could not parse the config. First fix the syntax, then remove any dialkit stub aliases so the new imports resolve to dialstudio' });
      } else mentions.push({ file, line: 0, text: 'mentions dialkit and could not be read; check it by hand' });
      continue;
    }
    const stubs = configAliases(root, mod);
    if (stubs.length) aliases.set(mod, stubs);
    for (const mention of stringMentions(mod, stubs)) {
      if ('key' in mention) storage.push(mention);
      else mentions.push(mention);
    }
    const imports = dialkitImports(mod);
    const declared = findSites(mod, imports);
    if (!imports.size && !hasDialkitSource(mod) && !declared.length && !stubs.length) continue;
    mods.push(mod);
    sites.push(...declared);
  }
  for (const page of pages) for (const tag of page.tags) if (tag.copy) copies.add(tag.copy);
  // Stylesheets of the project's own (not a copy of DialKit's) that restyle the panel.
  for (const file of sourceFiles(root, [], /\.(css|scss|sass|less)$/i)) {
    if (copyOf(file)) continue;
    const text = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')); // not in comments
    const classes = panelClasses(text);
    if (!classes.length) continue;
    mentions.push({ file, line: lineOf(text, text.search(PANEL_CLASS)), text: `styles DialKit's panel (${listed(classes)}): ${IN_SIDEBAR} these rules do not reach it there; remove them, or keep them only for the page on its own` });
  }
  return { mods, aliases, sites, mentions, storage, pages, copies: [...copies].sort(), links: outsideLinks(root, linked) };
}

/**
 * The links among `files` whose target is outside `root` and uses DialKit (a file that mentions it, or a folder with
 * one). Following them would read, and --write change, another project's files, so the command does neither; it
 * keeps only the text of the target's files that use DialKit, to tell which exported panels they declare.
 */
function outsideLinks(root: string, files: string[]): Scan['links'] {
  const inside = (target: string) => !path.relative(fs.realpathSync(root), target).startsWith('..');
  const mentions = (file: string) => SOURCE_FILE.test(file) && /dialkit/i.test(fs.readFileSync(file, 'utf8'));
  const out: Scan['links'] = [];
  for (const file of files) {
    let target: string;
    try {
      target = fs.realpathSync(file);
    } catch {
      continue; // points nowhere
    }
    if (inside(target)) continue;
    const stat = fs.statSync(target);
    const using = stat.isDirectory() ? sourceFiles(target).filter(mentions) : stat.isFile() && mentions(target) ? [target] : [];
    if (using.length || (stat.isDirectory() && /(^|[\\/])dialkit$/i.test(target))) out.push({ file, target, text: using.map((f) => fs.readFileSync(f, 'utf8')).join('\n') });
  }
  return out;
}

/** The copy of DialKit `file` is part of: its folder named dialkit, or the file itself when it is named dialkit…. */
function copyOf(file: string): string | null {
  const parts = file.split(/[\\/]/);
  const i = parts.findIndex((part, k) => k < parts.length - 1 && part.toLowerCase() === 'dialkit');
  if (i >= 0) return parts.slice(0, i + 1).join(path.sep);
  return /^dialkit[\w.-]*\.(c|m)?(js|css)$/i.test(parts[parts.length - 1]) ? file : null;
}

/** The tags of an HTML page that load a DialKit build, and the page's scripts (with what they import). */
function buildTags(root: string, file: string, text: string): Page {
  const tags: BuildTag[] = [];
  const scripts: string[] = [];
  const tagRe = /<(script|link)\b[^>]*>/gi;
  for (let m; (m = tagRe.exec(text)); ) {
    const attr = /\s(src|href)\s*=\s*(["'])([^"']*)\2/i.exec(m[0]);
    if (!attr) continue;
    const url = attr[3];
    if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) continue;
    const plain = url.replace(/[?#].*$/, '');
    // A root-relative URL is served from the project root, or from public/ (Vite).
    const local = plain.startsWith('/')
      ? [path.join(root, plain), path.join(root, 'public', plain)].find((f) => fs.existsSync(f)) ?? path.join(root, plain)
      : path.resolve(path.dirname(file), plain);
    const start = m.index + attr.index + attr[0].length - 1 - url.length;
    const kind = m[1].toLowerCase() === 'script' ? 'script' : /\.css$/i.test(plain) ? 'style' : null;
    const copy = kind ? copyOf(local) : null;
    if (kind && copy) {
      const installed = /[\\/]node_modules[\\/]/.test(local);
      // The URL of the folder that holds the copy: the copy's own path, less as many segments as it has past it.
      const past = path.relative(path.dirname(copy), local).split(path.sep).length;
      const base = plain.split('/').slice(0, -past).join('/');
      tags.push({
        kind, line: lineOf(text, m.index), start, end: start + url.length,
        copy: installed ? null : copy,
        target: installed ? null : path.join(path.dirname(copy), 'dialstudio', buildFile(kind)),
        next: installed ? null : `${base ? `${base}/` : ''}dialstudio/${buildFile(kind)}`,
      });
    } else if (kind === 'script' && fs.existsSync(local)) scripts.push(local);
  }
  return { file, text, tags, scripts: imported([...scripts, file]) };
}

/** `files` and every file of the project they import by a relative path, followed through. */
function imported(files: string[]): string[] {
  const seen = new Set<string>();
  const queue = [...files];
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)(["'])(\.{1,2}\/[^"']+)\1/g)) {
      const base = path.resolve(path.dirname(file), m[2]);
      const target = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.js'].map((ext) => base + ext).find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
      if (target) queue.push(target);
    }
  }
  return [...seen].filter((f) => !/\.html?$/i.test(f));
}

/** A class of DialKit's panel in a selector (`.dialkit-color-popover`). */
const PANEL_CLASS = /(?<![\w-])\.(dialkit-[a-z0-9-]+)/g;
const panelClasses = (text: string) => [...new Set([...text.matchAll(PANEL_CLASS)].map((m) => `.${m[1]}`))];
/** Why code or styles that reach into the panel stop working in the workbench (docs/adr/0004). */
const IN_SIDEBAR = "in the workbench the controls are drawn in its sidebar, outside this page's document, so";
const listed = (items: string[]) => `${items.slice(0, 4).join(', ')}${items.length > 4 ? `, … ${items.length} in all` : ''}`;

/** Strings in the code that name DialKit, other than the module names the command rewrites. */
function stringMentions(mod: Mod, aliases: Alias[]): (Scan['mentions'][number] | Scan['storage'][number])[] {
  const sources = new Set([...sourceNodes(mod), ...aliases.flatMap(({ key, target }) => [key, target])]);
  // The alias report already quotes the whole path expression. Other arguments (e.g. a storage read) still count.
  for (const { target } of aliases) {
    if (target.type !== 'CallExpression') continue;
    const callee = target.callee;
    if (callee.type === 'MemberExpression' && !callee.computed && callee.object.name === 'path' && ['resolve', 'join'].includes(callee.property.name)) {
      for (const arg of target.arguments) if (arg.type === 'StringLiteral' && !arg.value.startsWith('dialkit:')) sources.add(arg);
    }
    const url = target.arguments[0];
    if (callee.name === 'fileURLToPath' && url?.type === 'NewExpression' && url.callee.name === 'URL' && url.arguments[0]?.type === 'StringLiteral') {
      sources.add(url.arguments[0]);
    }
  }
  const out: (Scan['mentions'][number] | Scan['storage'][number])[] = [];
  const visit = (n: N) => {
    const value = n.type === 'StringLiteral' ? n.value : n.type === 'TemplateElement' ? n.value.cooked : null;
    // A selector or class list naming the panel's elements (`.dialkit-color-host, .dialkit-color-popover`).
    if (typeof value === 'string' && /(?<![\w-])\.dialkit-[a-z0-9]/.test(value) && /^[\s\w.#,>+~:\-[\]="'()*]+$/.test(value) && !sources.has(n)) {
      const classes = panelClasses(value);
      out.push({ file: mod.file, line: lineOf(mod.text, n.start), text: `reaches into DialKit's panel (${listed(classes)}): ${IN_SIDEBAR} this finds nothing there (the page opened on its own still has its panel); remove it, or keep it only for the page on its own` });
      for (const c of children(n)) visit(c);
      return;
    }
    // A name or a key (no spaces) that says dialkit; prose that mentions it is not code that uses it.
    if (typeof value === 'string' && /dialkit/.test(value) && !/\s/.test(value) && !sources.has(n)) {
      const line = lineOf(mod.text, n.start);
      const parent = mod.parents.get(n);
      if (/^dialkit:/.test(value)) out.push({ file: mod.file, line, key: value, op: storageOp(mod, n), ...((n.type === 'TemplateElement' && !n.tail) || /[-_:./]$/.test(value) ? { open: true } : {}) });
      else if (parent?.type === 'ImportDeclaration' && parent.source === n && /^(?:\.{1,2}|@)\//.test(value)) {
        out.push({ file: mod.file, line, text: `imports from ${JSON.stringify(value)}: keep this path for project code such as a feature flag. Import any DialKit APIs directly from dialstudio` });
      } else out.push({ file: mod.file, line, text: `mentions ${JSON.stringify(value.length > 60 ? `${value.slice(0, 57)}...` : value)}; check it by hand` });
    }
    for (const c of children(n)) visit(c);
  };
  visit(mod.ast.program);
  return out;
}

/**
 * What the code does with a `dialkit:` key: the localStorage call it is given to, directly or through the const that
 * holds it. Anything else counts as a read.
 */
function storageOp(mod: Mod, key: N): 'reads' | 'writes' | 'removes' {
  const uses = [key];
  const declarator = mod.parents.get(key);
  if (declarator?.type === 'VariableDeclarator' && declarator.init === key && declarator.id.type === 'Identifier') {
    const binding = lookupBinding(mod, declarator.id);
    if (binding) uses.push(...(refIndex(mod).refs.get(binding) ?? []));
  }
  const methods = uses.map((use) => {
    const call = mod.parents.get(use);
    const callee = call?.type === 'CallExpression' && call.arguments[0] === use ? unwrap(call.callee) : null;
    return callee?.type === 'MemberExpression' && !callee.computed ? callee.property.name as string : null;
  });
  if (methods.includes('setItem')) return 'writes';
  if (methods.includes('removeItem') && !methods.includes('getItem')) return 'removes';
  return 'reads';
}

/** Local names of what the module imports from dialkit, to the imported name. */
function dialkitImports(mod: Mod): Map<string, string> {
  const out = new Map<string, string>();
  for (const st of mod.ast.program.body as N[]) {
    if (st.type !== 'ImportDeclaration' || dialkitSource(st.source.value) === null) continue;
    for (const sp of st.specifiers as N[]) {
      if (sp.type === 'ImportSpecifier') out.set(sp.local.name, sp.imported.type === 'Identifier' ? sp.imported.name : sp.imported.value);
    }
  }
  return out;
}

function hasDialkitSource(mod: Mod): boolean {
  return sourceNodes(mod).length > 0;
}

/** The string literals naming a dialkit module: imports, re-exports, `import()` and `require()`. */
function sourceNodes(mod: Mod): N[] {
  const out: N[] = [];
  const visit = (n: N) => {
    if ((n.type === 'ImportDeclaration' || n.type === 'ExportNamedDeclaration' || n.type === 'ExportAllDeclaration') && n.source && dialkitSource(n.source.value) !== null) out.push(n.source);
    if ((n.type === 'CallExpression' && (n.callee.type === 'Import' || (n.callee.type === 'Identifier' && n.callee.name === 'require'))) || n.type === 'ImportExpression') {
      const arg = n.type === 'ImportExpression' ? n.source : n.arguments[0];
      if (arg?.type === 'StringLiteral' && dialkitSource(arg.value) !== null) out.push(arg);
    }
    for (const c of children(n)) visit(c);
  };
  visit(mod.ast.program);
  return out;
}

function findSites(mod: Mod, imports: Map<string, string>): Site[] {
  const sites: Site[] = [];
  const visit = (n: N) => {
    const member = n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed && n.callee.object.type === 'Identifier'
      && n.callee.object.name === 'DialKit' && !lookupBinding(mod, n.callee.object) ? n.callee.property.name as string : null;
    if (n.type === 'CallExpression' && (n.callee.type === 'Identifier' || member)) {
      const callee = member ?? imports.get(n.callee.name);
      if (callee && DECLARE.has(callee)) {
        const [nameArg, configArg, optionsArg] = n.arguments as N[];
        const options = unwrap(optionsArg);
        const idProp = options?.type === 'ObjectExpression' ? (options.properties as N[]).find((p) => keyName(p) === 'id') : undefined;
        const idValue = idProp ? unwrap(idProp.value) : null;
        const nameNode = unwrap(nameArg);
        const parent = mod.parents.get(n);
        let result: Binding | null = null;
        if (parent?.type === 'VariableDeclarator' && parent.init === n && parent.id.type === 'Identifier') result = lookupBinding(mod, parent.id);
        sites.push({
          mod, call: n, callee,
          id: idValue?.type === 'StringLiteral' ? idValue.value : null,
          // A template with a fixed start or end (`state-${id}`); `${id}` alone tells nothing apart.
          idPattern: idValue?.type === 'TemplateLiteral' && idValue.expressions.length && (idValue.quasis[0].value.cooked || idValue.quasis[idValue.quasis.length - 1].value.cooked)
            ? { prefix: idValue.quasis[0].value.cooked ?? '', suffix: idValue.quasis[idValue.quasis.length - 1].value.cooked ?? '' }
            : null,
          name: nameNode?.type === 'StringLiteral' ? nameNode.value : null,
          config: literalConfig(mod, configArg),
          configBinding: unwrap(configArg)?.type === 'Identifier' ? lookupBinding(mod, unwrap(configArg)!) : null,
          options: options?.type === 'ObjectExpression' ? options : null,
          result,
          line: lineOf(mod.text, n.start),
          global: member !== null,
        });
      }
    }
    for (const c of children(n)) visit(c);
  };
  visit(mod.ast.program);
  return sites;
}

function literalConfig(mod: Mod, arg: N | undefined): N | null {
  let node = unwrap(arg);
  if (node?.type === 'Identifier') {
    const binding = lookupBinding(mod, node);
    node = binding?.kind === 'const' ? unwrap(binding.init) : null;
  }
  return node?.type === 'ObjectExpression' && !(node.properties as N[]).some((p) => p.type !== 'ObjectProperty' || keyName(p) === null) ? node : null;
}

/**
 * Where a config built at run time is built: the function the call (or the const it is kept in) calls, and the file
 * and line that declare it (followed one import away), or the expression itself when it calls nothing by name.
 */
export function builderOf(site: Site): { name: string | null; file: string; line: number } {
  const { mod } = site;
  let node = unwrap(site.call.arguments[1]);
  if (node?.type === 'Identifier') {
    const binding = lookupBinding(mod, node);
    if (binding?.init) node = unwrap(binding.init);
  }
  const here = { name: null, file: mod.file, line: lineOf(mod.text, (node ?? site.call).start) };
  const callee = node?.type === 'CallExpression' ? unwrap(node.callee) : null;
  if (callee?.type !== 'Identifier') return here;
  const binding = lookupBinding(mod, callee);
  if (!binding) return here;
  if (binding.kind !== 'import') return { name: callee.name, file: mod.file, line: lineOf(mod.text, binding.id.start) };
  const declared = binding.source?.startsWith('.') ? exportedDeclaration(path.resolve(path.dirname(mod.file), binding.source), binding.imported ?? callee.name) : null;
  return declared ? { name: callee.name, ...declared } : { name: callee.name, file: mod.file, line: lineOf(mod.text, binding.id.start) };
}

/** The file and line that declare the export `name` of the module at `base` (extension tried as a bundler would). */
function exportedDeclaration(base: string, name: string): { file: string; line: number } | null {
  const file = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.js'].map((ext) => base + ext).find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
  if (!file) return null;
  let mod: Mod;
  try {
    mod = parseModule(file, fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  for (const st of mod.ast.program.body as N[]) {
    const decl = st.type === 'ExportNamedDeclaration' ? st.declaration : null;
    if (!decl) continue;
    const ids: N[] = decl.type === 'VariableDeclaration' ? (decl.declarations as N[]).map((d) => d.id) : decl.id ? [decl.id] : [];
    const id = ids.find((x) => x.type === 'Identifier' && x.name === name);
    if (id) return { file, line: lineOf(mod.text, id.start) };
  }
  return null;
}

/** Why the command leaves a literal config as it is, or null when it can change it and every read of it. */
export function untouchable(site: Site, id: string): string | null {
  const uses = site.configBinding ? (refIndex(site.mod).refs.get(site.configBinding) ?? []).filter((ref) => ref !== unwrap(site.call.arguments[1])) : [];
  if (uses.length) return `${id}'s config ${site.configBinding!.id.name} is read elsewhere too (line ${lineOf(site.mod.text, uses[0].start)}), so it is not changed`;
  if (site.configBinding && refIndex(site.mod).exported.has(site.configBinding)) return `${id}'s config ${site.configBinding.id.name} is exported, so it is not changed`;
  return null;
}

/** The value node of `path` in a literal config, or null when it is not written out there. */
export function configValue(config: N, path: string): N | null {
  let node: N | null = config;
  for (const key of path.split('.')) {
    if (node?.type !== 'ObjectExpression') return null;
    const prop: N | undefined = (node.properties as N[]).find((p) => p.type === 'ObjectProperty' && keyName(p) === key);
    node = prop ? unwrap(prop.value) : null;
  }
  return node;
}

/**
 * Every read of the site's values the code makes, by DialKit path. `paths` are the panel's control paths and folder
 * labels. The values are followed under another name (`const dials = v`, `const shape = v.外形`) and taken apart
 * (`const { 外形: shape, 显示 } = v`); `gone` are the declarators that only did that, which go once every read through
 * them reads the values directly. `others` are uses that are not a plain read of a value: the whole object handed on,
 * a computed key.
 */
export function reads(site: Site, paths: Set<string>, folders: Set<string>): { reads: Read[]; others: N[]; gone: N[] } {
  const out: Read[] = [];
  const others: N[] = [];
  const gone: N[] = [];
  if (!site.result) return { reads: out, others, gone };
  const { mod } = site;
  const viaValues = site.callee.startsWith('create');
  const outer = (ref: N, depth: number) => {
    let node = ref;
    for (let i = 0; i < depth; i++) {
      let p = mod.parents.get(node)!;
      while (p && (p.type === 'TSNonNullExpression' || p.type === 'ParenthesizedExpression' || p.type === 'TSAsExpression')) { node = p; p = mod.parents.get(node)!; }
      node = p;
    }
    return node;
  };
  const index = refIndex(mod);
  const isFolder = (keys: string[]) => keys.length === 0 || folders.has(keys.join('.'));
  /** A read through `ref`, under `prefix` (the path the name it reads stands for). */
  const resolve = (ref: N, prefix: string[], into: Read[], alias?: Binding): boolean => {
    const keys = memberPathOf(mod, ref);
    const full = [...prefix, ...keys];
    // A name that stands for one value is read as it is (n = prefix.length); otherwise at least one key further.
    for (let n = full.length; n >= Math.max(prefix.length, 1); n--) {
      const candidate = full.slice(0, n).join('.');
      if (paths.has(candidate)) {
        const node = outer(ref, n - prefix.length);
        const parent = mod.parents.get(node);
        into.push({ path: candidate, node, via: ref, alias, shorthand: parent?.type === 'ObjectProperty' && parent.shorthand && parent.value === node });
        return true;
      }
    }
    return false;
  };
  /** Follow `ref` and what it is given to: true when every use ends in a read. */
  const follow = (ref: N, prefix: string[], into: Read[], dropped: N[], alias?: Binding): boolean => {
    if (resolve(ref, prefix, into, alias)) return true;
    const keys = memberPathOf(mod, ref);
    const full = [...prefix, ...keys];
    const member = keys.length ? outer(ref, keys.length) : ref;
    const declarator = mod.parents.get(member);
    if (declarator?.type !== 'VariableDeclarator' || declarator.init !== member || !isFolder(full)) return false;
    const declaration = mod.parents.get(declarator);
    if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') return false;
    const names: [Binding | null, string[]][] = [];
    if (declarator.id.type === 'Identifier') names.push([lookupBinding(mod, declarator.id), full]);
    else if (declarator.id.type === 'ObjectPattern') {
      for (const prop of declarator.id.properties as N[]) {
        const key = prop.type === 'ObjectProperty' && !prop.computed ? keyName(prop) : null;
        if (key === null || prop.value.type !== 'Identifier') return false;
        names.push([lookupBinding(mod, prop.value), [...full, key]]);
      }
    } else return false;
    for (const [binding, at] of names) {
      if (!binding) return false;
      if (!paths.has(at.join('.')) && !isFolder(at)) return false;
      for (const use of index.refs.get(binding) ?? []) if (!follow(use, at, into, dropped, binding)) return false;
    }
    dropped.push(declarator);
    return true;
  };
  for (const ref of index.refs.get(site.result) ?? []) {
    if (viaValues) {
      const keys = memberPathOf(mod, ref);
      // The controller handed on, or values given to a listener: read by keys the command does not follow.
      const call = keys.length === 1 ? mod.parents.get(outer(ref, 1)) : null;
      const listener = call?.type === 'CallExpression' && keys[0] === 'subscribe' ? unwrap(call.arguments[0]) : null;
      if (!keys.length || keys[0] === 'getValues' || (listener && /Function/.test(listener.type) && listener.params.length)) {
        others.push(ref);
        continue;
      }
      if (keys[0] !== 'values') continue; // a controller's other members (setValue...) stay as they are
      if (resolveValues(ref)) continue;
      others.push(ref);
      continue;
    }
    const into: Read[] = [];
    const dropped: N[] = [];
    if (follow(ref, [], into, dropped)) {
      out.push(...into);
      gone.push(...dropped);
    } else others.push(ref);
  }
  return { reads: out, others, gone };

  function resolveValues(ref: N): boolean {
    const keys = memberPathOf(mod, ref).slice(1);
    for (let n = keys.length; n > 0; n--) {
      const candidate = keys.slice(0, n).join('.');
      if (paths.has(candidate)) {
        out.push({ path: candidate, node: outer(ref, n + 1), via: ref });
        return true;
      }
    }
    return false;
  }
}

/**
 * English keys the code suggests for values it reads: a read written to an English property (`radius: shape.圆角`,
 * `feel.radius = v.外形.圆角`) or passed after an English name (`set("cap-middle", v.对齐.中线)`). A path read into two
 * different names gets none.
 */
export function suggestedKeys(site: Site, found: Read[]): Map<string, string> {
  const { mod } = site;
  const seen = new Map<string, Set<string>>();
  for (const read of found) {
    const parent = mod.parents.get(read.node);
    let name: string | null = null;
    if (parent?.type === 'ObjectProperty' && parent.value === read.node && !parent.computed) name = keyName(parent);
    else if (parent?.type === 'AssignmentExpression' && parent.right === read.node && parent.left.type === 'MemberExpression' && !parent.left.computed) name = parent.left.property.name;
    else if (parent?.type === 'CallExpression' && parent.arguments.indexOf(read.node) > 0 && parent.arguments[0].type === 'StringLiteral') name = parent.arguments[0].value;
    const key = name ? camel(name) : null;
    if (!key) continue;
    const names = seen.get(read.path) ?? new Set();
    names.add(key);
    seen.set(read.path, names);
  }
  const out = new Map<string, string>();
  for (const [p, names] of seen) if (names.size === 1) out.set(p, [...names][0]);
  return out;
}

/**
 * English keys the project's code writes beside each label, by DialKit path: a spec that lists every control once,
 * `light: ['灯光', { power: ['亮度', 0.5, 0, 1] }]` (`灯光.亮度` → `lightPower`), or `power: ['亮度', …]` for a control
 * outside a folder. Read from every source file whose text has one of the labels, since such a spec is often in a file
 * that does not mention DialKit. A path written under two different keys gets none.
 */
export function writtenKeys(root: string, paths: string[]): Map<string, string> {
  const wanted = new Set(paths);
  const labels = [...new Set(paths.map((p) => p.split('.').pop()!))];
  const seen = new Map<string, Set<string>>();
  const str = (n: N | undefined | null): string | null => (n && unwrap(n)?.type === 'StringLiteral' ? unwrap(n)!.value : null);
  /** `['Label', …]`: the label of an entry written as an array that starts with it. */
  const labelOf = (value: N | undefined): string | null => (value && unwrap(value)?.type === 'ArrayExpression' ? str(unwrap(value)!.elements[0]) : null);
  const note = (p: string, key: string) => {
    if (!wanted.has(p) || !KEY.test(key)) return;
    seen.set(p, (seen.get(p) ?? new Set()).add(key));
  };
  for (const file of sourceFiles(root)) {
    const text = fs.readFileSync(file, 'utf8');
    // Written as is, or escaped as a bundler writes it (`\u4EAE`): an escaped file is read whole.
    if (!/\\u[0-9a-fA-F]{4}/.test(text) && !labels.some((label) => text.includes(label))) continue;
    let mod: Mod;
    try {
      mod = parseModule(file, text);
    } catch {
      continue;
    }
    const visit = (n: N, folder: { label: string; key: string } | null) => {
      if (n.type === 'ObjectProperty' && !n.computed) {
        const key = keyName(n);
        const value = unwrap(n.value);
        const label = value ? labelOf(value) : null;
        if (key && value && label !== null) {
          const items = unwrap(value.elements[1]);
          // A folder: its controls are the entries of the object after its label. An object with a `type` is one
          // control's config (`['模式', { type: 'select', options: […] }]`), not a folder.
          const isConfig = items?.type === 'ObjectExpression' && items.properties.some((q: N) => q.type === 'ObjectProperty' && keyName(q) === 'type' && unwrap(q.value)?.type === 'StringLiteral');
          if (items?.type === 'ObjectExpression' && !isConfig) {
            for (const c of children(items)) visit(c, { label, key });
            return;
          }
          if (folder) note(`${folder.label}.${label}`, folder.key + key.charAt(0).toUpperCase() + key.slice(1));
          else note(label, key);
          return;
        }
      }
      for (const c of children(n)) visit(c, n.type === 'ObjectExpression' ? folder : null);
    };
    visit(mod.ast.program, null);
  }
  const out = new Map<string, string>();
  for (const [p, keys] of seen) if (keys.size === 1) out.set(p, [...keys][0]);
  return out;
}

/** What a value is applied to: a name to compare (`robot`), and how a reason shows it (`<Robot>`). */
export type Target = { name: string; shown: string };

/** Names that say nothing about what is on screen: a value passed through them is followed further out. */
const PASS_THROUGH = new Set(['Math', 'JSON', 'Object', 'Number', 'String', 'Array', 'Boolean', 'console', 'window', 'document', 'globalThis', 'Date', 'React']);

/**
 * The element on screen the code applies each value to (issue #98), by DialKit path: the component a read is a prop
 * of (`<Robot x={v.x}>`), an element by its ref, id or class (`<div ref={ballRef} style={{ … }}>`), or the object it is
 * assigned to or handed to (`ball.style.left = …`, `ball.animate(…)`). A path whose reads go to two things gets none.
 */
export function appliedTo(site: Site, found: Read[]): Map<string, Target> {
  const { mod } = site;
  const seen = new Map<string, Map<string, Target>>();
  for (const read of found) {
    const target = targetOf(mod, read.node);
    if (!target) continue;
    const targets = seen.get(read.path) ?? new Map<string, Target>();
    if (!targets.has(target.name)) targets.set(target.name, target);
    seen.set(read.path, targets);
  }
  const out = new Map<string, Target>();
  for (const [p, targets] of seen) if (targets.size === 1) out.set(p, [...targets.values()][0]);
  return out;
}

function targetOf(mod: Mod, node: N): Target | null {
  let child = node;
  for (let p = mod.parents.get(child); p; child = p, p = mod.parents.get(p)) {
    switch (p.type) {
      case 'JSXAttribute': return elementTarget(mod.parents.get(p));
      case 'JSXElement': return elementTarget(p.openingElement);
      case 'AssignmentExpression': {
        if (p.right !== child) return null;
        const name = rootName(p.left);
        return name && p.left.type !== 'Identifier' ? named(name, name) : null;
      }
      case 'CallExpression': case 'OptionalCallExpression': case 'NewExpression': {
        if (p.callee === child) continue;
        const callee = unwrap(p.callee);
        const name = p.type === 'NewExpression' ? (callee?.type === 'Identifier' ? callee.name : null)
          : callee && (callee.type === 'MemberExpression' || callee.type === 'OptionalMemberExpression') ? rootName(callee) : null;
        if (name && !PASS_THROUGH.has(name)) return named(name, p.type === 'NewExpression' ? `new ${name}` : name);
        continue;
      }
      default:
        if (/Statement$|Declaration$|Declarator$|Function|Program|Class/.test(p.type)) return null;
    }
  }
  return null;
}

/** A component by its name; an element by its ref, id or first class. */
function elementTarget(opening: N | undefined): Target | null {
  if (!opening || opening.type !== 'JSXOpeningElement') return null;
  const tag = jsxName(opening.name);
  const last = tag.split('.').pop() ?? '';
  if (/^[A-Z]/.test(last)) return named(last, `<${tag}>`);
  for (const attr of opening.attributes as N[]) {
    if (attr.type !== 'JSXAttribute' || attr.name.type !== 'JSXIdentifier') continue;
    const value = attr.value?.type === 'JSXExpressionContainer' ? unwrap(attr.value.expression) : attr.value;
    if (attr.name.name === 'ref' && value) {
      const name = value.type === 'Identifier' ? value.name : value.type === 'MemberExpression' && !value.computed ? value.property.name : null;
      if (name) return named(name.replace(/Ref$/, '') || name, `ref={${name}}`);
    }
    if ((attr.name.name === 'id' || attr.name.name === 'className') && value?.type === 'StringLiteral' && value.value.trim()) {
      const word = value.value.trim().split(/\s+/)[0];
      return named(word, attr.name.name === 'id' ? `#${word}` : `.${word}`);
    }
  }
  return null;
}

function jsxName(name: N): string {
  if (name.type === 'JSXIdentifier') return name.name;
  if (name.type === 'JSXMemberExpression') return `${jsxName(name.object)}.${name.property.name}`;
  return '';
}

/** `ball.style.left` → `ball`; `this.ball.x` → `ball`. */
function rootName(node: N): string | null {
  let n: N | null = unwrap(node);
  let last: string | null = null;
  while (n && (n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression')) {
    if (!n.computed && n.property.type === 'Identifier') last = n.property.name;
    n = unwrap(n.object);
  }
  if (n?.type === 'Identifier') return n.name;
  if (n?.type === 'ThisExpression') return last;
  return null;
}

function named(name: string, shown: string): Target | null {
  const key = camel(name);
  return key ? { name: key.charAt(0).toLowerCase() + key.slice(1), shown } : null;
}

/** `cap-middle` → `capMiddle`; null when the result is not a plain English identifier. */
export function camel(text: string): string | null {
  const words = text.replace(/^--/, '').split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (!words.length) return null;
  const key = words.map((w, i) => (i ? w.charAt(0).toUpperCase() + w.slice(1) : w.charAt(0).toLowerCase() + w.slice(1))).join('');
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(key) ? key : null;
}

/** What one site becomes: its Subject's key and label, its controls (by DialKit path) and the replay buttons it loses. */
export type SiteEdit = {
  key: string;
  label: string;
  /** New key by DialKit path, in the order the flat config lists them. */
  controls: [string, string][];
  /** Paths of playback buttons: they leave the config and call the handler from the title bar's replay. */
  replay: string[];
  /** The values are handed on whole: wrap them in a function that gives them DialKit's shape, and leave the reads. */
  shape?: boolean;
};

/** A JavaScript name can be written bare as a property key. */
const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u;

/**
 * The function that gives a Subject's flat values the nested shape DialKit gave them, the same object for the same
 * values (so code that compares them, as a hook's dependency, sees no change where there is none).
 */
function shapeFunction(mod: Mod, edit: SiteEdit, fn: string, str: (text: string) => string): string {
  type Tree = Map<string, Tree | string>;
  const tree: Tree = new Map();
  for (const [from, key] of edit.controls) {
    const parts = from.split('.');
    let node = tree;
    for (const part of parts.slice(0, -1)) {
      if (!(node.get(part) instanceof Map)) node.set(part, new Map());
      node = node.get(part) as Tree;
    }
    node.set(parts[parts.length - 1], `v.${key}`);
  }
  const write = (node: Tree): string => `{ ${[...node].map(([k, v]) => `${IDENTIFIER.test(k) ? k : str(k)}: ${typeof v === 'string' ? v : write(v)}`).join(', ')} }`;
  const typed = /\.(m|c)?tsx?$/.test(mod.file);
  const map = `${fn}s`;
  const eol = mod.eol;
  return [
    `const ${map} = new WeakMap${typed ? '<object, unknown>' : ''}();`,
    '',
    `/** ${edit.label}'s values in the shape DialKit gave them, for the code that takes them whole (dialstudio migrate). */`,
    `function ${fn}${typed ? `<V extends Record<${edit.controls.map(([, key]) => str(key)).join(' | ')}, unknown>>(v: V)` : '(v)'} {`,
    `  const shape = ${write(tree)};`,
    `  if (!${map}.has(v)) ${map}.set(v, shape);`,
    `  return ${map}.get(v)${typed ? ' as typeof shape' : ''};`,
    '}',
  ].join(eol);
}

/** `base`, or `base2`, `base3`…: the first name the module uses nowhere, with its cache (`…s`) free as well. */
function freeName(mod: Mod, base: string): string {
  const used = (name: string) => new RegExp(`(^|[^\\w$])${name}s?($|[^\\w$])`, 'u').test(mod.text);
  let name = base;
  for (let n = 2; used(name); n++) name = `${base}${n}`;
  return name;
}

/** What a use of the values hands them to, in a few words of the code: `dials={v}`, `readDials(SPEC, v)`. */
function handedTo(mod: Mod, ref: N): string {
  const STOP = new Set(['JSXAttribute', 'CallExpression', 'NewExpression', 'VariableDeclarator', 'ObjectProperty', 'ReturnStatement', 'AssignmentExpression', 'SpreadElement', 'JSXSpreadAttribute']);
  for (let n: N | undefined = mod.parents.get(ref); n; n = mod.parents.get(n)) {
    if (!STOP.has(n.type)) continue;
    const text = mod.text.slice(n.start, n.end).replace(/\s+/g, ' ');
    return text.length > 60 ? `${text.slice(0, 57)}...` : text;
  }
  return mod.text.slice(ref.start, ref.end);
}

/** The statement of the program that holds `node`. */
function topStatement(mod: Mod, node: N): N {
  let n = node;
  for (let p = mod.parents.get(n); p && p.type !== 'Program'; n = p, p = mod.parents.get(p));
  return n;
}

/** A replacement of the text between two offsets. */
export type TextEdit = { start: number; end: number; text: string };

/** `text` with `edits` (which do not overlap) made. */
export function applyEdits(text: string, edits: TextEdit[]): string {
  const s = new MagicString(text);
  for (const edit of edits) s.overwrite(edit.start, edit.end, edit.text);
  return s.toString();
}

/**
 * Edits to one module: imports, each site given an edit, and extra edits (build tags or stub aliases). Returns
 * the new text, and reports through `manual` what it could not do.
 */
export function rewriteModule(mod: Mod, edits: Map<Site, SiteEdit>, manual: (line: number, text: string) => void, extra: TextEdit[] = []): string {
  const s = new MagicString(mod.text);
  for (const edit of extra) s.overwrite(edit.start, edit.end, edit.text);
  const str = quoter(mod);
  for (const node of sourceNodes(mod)) {
    const sub = dialkitSource(node.value)!;
    if (ENTRIES.has(sub)) s.overwrite(node.start + 1, node.end - 1, `dialstudio${sub}`);
    else manual(lineOf(mod.text, node.start), `imports dialkit${sub}, which Dialstudio does not have: use dialstudio (React) or dialstudio/vanilla`);
  }
  dropRootOptions(mod, s);
  let needsReplay: string | null = null;
  for (const [site, edit] of edits) {
    if (!site.config) continue;
    // The flat config, in DialKit's order, each value written as the code wrote it.
    const indent = lineIndent(mod.text, (site.config.properties as N[])[0]?.start ?? site.config.start);
    const closing = lineIndent(mod.text, site.config.start);
    const written = edit.controls.map(([from, key]) => `${key}: ${mod.text.slice(configValue(site.config!, from)!.start, configValue(site.config!, from)!.end)}`);
    const oneLine = !/\n/.test(mod.text.slice(site.config.start, site.config.end));
    s.overwrite(site.config.start, site.config.end, oneLine
      ? `{ ${written.join(', ')} }`
      : `{${mod.eol}${written.map((entry) => `${indent}${entry},`).join(mod.eol)}${mod.eol}${closing}}`);
    const nameNode = unwrap(site.call.arguments[0]);
    if (nameNode) s.overwrite(nameNode.start, nameNode.end, str(edit.label));
    const keys = new Map(edit.controls);
    if (site.options) {
      const props = site.options.properties as N[];
      const idProp = props.find((p) => keyName(p) === 'id');
      if (idProp) s.overwrite(idProp.value.start, idProp.value.end, str(edit.key));
      else s.appendLeft(site.options.start + 1, ` id: ${str(edit.key)},`);
      for (const prop of props) if (['persist', 'legacyId', 'retainOnUnmount'].includes(keyName(prop) ?? '')) removeProperty(s, mod, props, prop, site.options);
      const onAction = props.find((p) => keyName(p) === 'onAction');
      if (edit.replay.length) {
        const vanilla = site.callee.startsWith('create');
        const replayCall = site.global ? 'DialKit.createPlaybarReplay' : vanilla ? 'createPlaybarReplay' : 'usePlaybarReplay';
        if (!site.global) needsReplay = replayCall;
        const statement = enclosingStatement(mod, site.call);
        const stillActions = edit.controls.some(([from]) => unwrap(configValue(site.config!, from))?.type === 'ObjectExpression' && (unwrap(configValue(site.config!, from))!.properties as N[]).some((p: N) => keyName(p) === 'type' && unwrap(p.value)?.value === 'action'));
        const stIndent = lineIndent(mod.text, statement.start);
        if (onAction && statement) {
          const fn = onAction.type === 'ObjectMethod' ? null : unwrap(onAction.value);
          let handler: string;
          if (fn && (fn.type === 'Identifier' || fn.type === 'MemberExpression')) handler = mod.text.slice(fn.start, fn.end);
          else if (fn && (fn.type === 'ArrowFunctionExpression' || fn.type === 'FunctionExpression')) {
            handler = `on${upper(edit.key)}Action`;
            const param = fn.params[0];
            const typed = /\.(m|c)?tsx?$/.test(mod.file) && param?.type === 'Identifier' && !param.typeAnnotation;
            let text = mod.text.slice(fn.start, fn.end);
            if (typed) text = text.slice(0, param.end - fn.start) + ': string' + text.slice(param.end - fn.start);
            s.appendLeft(statement.start, `const ${handler} = ${reindent(text, lineIndent(mod.text, onAction.start), stIndent)};${mod.eol}${stIndent}`);
            if (stillActions) s.overwrite(onAction.value.start, onAction.value.end, handler);
          } else {
            manual(site.line, `the replay button ${edit.replay.join(', ')} is now the title bar's replay: call ${replayCall}(() => …) with what onAction did for it`);
            continue;
          }
          if (!stillActions && fn && fn.type !== 'Identifier' && fn.type !== 'MemberExpression') removeProperty(s, mod, props, onAction, site.options);
          const calls = edit.replay.map((p) => `${handler}(${str(p)})`).join('; ');
          s.appendLeft(statement.end, `${mod.eol}${stIndent}${replayCall}(() => ${calls});`);
        } else {
          manual(site.line, `the replay button ${edit.replay.join(', ')} had no onAction to call: give the page ${replayCall}(() => …) to start it over`);
        }
      }
    }
    // Reads of the values.
    const paths = new Set(edit.controls.map(([from]) => from));
    const folders = new Set(edit.controls.flatMap(([from]) => from.split('.').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('.'))));
    const found = reads(site, new Set([...paths, ...edit.replay]), folders);
    if (edit.shape) {
      // Handed on whole: the values keep the shape DialKit gave them, so the code that takes them reads them as before.
      const fn = freeName(mod, `${edit.key}Shape`);
      s.appendLeft(site.call.start, `${fn}(`);
      s.appendRight(site.call.end, ')');
      const top = topStatement(mod, site.call);
      const at = (top.leadingComments as N[] | undefined)?.[0]?.start ?? top.start;
      s.appendLeft(at, `${shapeFunction(mod, edit, fn, str)}${mod.eol}${mod.eol}`);
      const other = found.others[0];
      const where = other ? `line ${lineOf(mod.text, other.start)}: ${handedTo(mod, other)}` : `line ${site.line}`;
      const keyMap = edit.controls.map(([from, key]) => `${from} → ${key}`);
      manual(site.line, `${site.id ?? edit.key}'s values are handed on whole (${where}), so ${fn}(…) gives them the shape they had: the code that takes them reads them as before. To read the new keys there (${keyMap.slice(0, 3).join(', ')}${keyMap.length > 3 ? ', …' : ''}), change it and drop ${fn}`);
      continue;
    }
    for (const read of found.reads) {
      const key = keys.get(read.path);
      if (!key) continue;
      const base = site.result!.id.name;
      const value = site.callee.startsWith('create') ? `${base}.values.${key}` : `${base}.${key}`;
      s.overwrite(read.node.start, read.node.end, read.shorthand ? `${mod.text.slice(read.node.start, read.node.end)}: ${value}` : value);
    }
    removeDeclarators(s, mod, found.gone);
    for (const other of found.others) manual(lineOf(mod.text, other.start), `${mod.text.slice(other.start, other.end)} is used as a whole here; read each value by its new key instead`);
  }
  if (needsReplay) addImport(s, mod, needsReplay, str);
  return s.toString();
}

/** DialRoot options DialKit had and Dialstudio does not: it is dark only (docs/adr/0005) and has no saved versions. */
const GONE_ROOT_OPTIONS = new Set(['theme', 'versions']);

/**
 * Removes `theme` and `versions` from `<DialRoot>` and from `createDialRoot({ … })` (imported, or `DialKit.` from a
 * script tag's build), which would not type-check or would mean nothing in Dialstudio.
 */
function dropRootOptions(mod: Mod, s: MagicString): void {
  const imported = dialkitImports(mod);
  const isNamed = (local: string, name: string) => imported.get(local) === name;
  const visit = (n: N) => {
    if (n.type === 'JSXOpeningElement' && n.name.type === 'JSXIdentifier' && isNamed(n.name.name, 'DialRoot')) {
      const attrs = n.attributes as N[];
      attrs.forEach((attr, i) => {
        if (attr.type !== 'JSXAttribute' || !GONE_ROOT_OPTIONS.has(attr.name.name)) return;
        s.remove(i ? attrs[i - 1].end : n.name.end, attr.end);
      });
    }
    if (n.type === 'CallExpression') {
      const callee = n.callee;
      const isRoot = (callee.type === 'Identifier' && isNamed(callee.name, 'createDialRoot'))
        || (callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && callee.object.name === 'DialKit' && callee.property.name === 'createDialRoot');
      const options = isRoot ? unwrap(n.arguments[0]) : null;
      if (options?.type === 'ObjectExpression') {
        const props = options.properties as N[];
        const gone = props.filter((p) => GONE_ROOT_OPTIONS.has(keyName(p) ?? ''));
        // Every property going: the object is emptied in one piece, so no commas are left over.
        if (gone.length === props.length && gone.length) s.overwrite(options.start, options.end, '{}');
        else for (const prop of gone) removeProperty(s, mod, props, prop, options);
      }
    }
    for (const c of children(n)) visit(c);
  };
  visit(mod.ast.program);
}

/** Strings written the way the module writes its imports: in single quotes when it does. */
export function quoter(mod: Mod): (text: string) => string {
  const first = (mod.ast.program.body as N[]).find((st) => st.type === 'ImportDeclaration');
  // Without an import, the module's first string says.
  const firstString = (n: N): N | null => {
    if (n.type === 'StringLiteral') return n;
    for (const c of children(n)) {
      const found = firstString(c);
      if (found) return found;
    }
    return null;
  };
  const sample = first ? first.source : firstString(mod.ast.program);
  const single = sample ? mod.text[sample.start] === "'" : false;
  return (text) => (single ? `'${JSON.stringify(text).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'` : JSON.stringify(text));
}

function upper(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1);
}

function lineIndent(text: string, offset: number): string {
  const start = text.lastIndexOf('\n', offset - 1) + 1;
  return /^[ \t]*/.exec(text.slice(start))![0];
}

function reindent(text: string, from: string, to: string): string {
  return text.split('\n').map((line, i) => (i && line.startsWith(from) ? to + line.slice(from.length) : line)).join('\n');
}

function enclosingStatement(mod: Mod, node: N): N {
  let n = node;
  for (let p = mod.parents.get(n); p; n = p, p = mod.parents.get(p)) {
    if (p.type === 'BlockStatement' || p.type === 'Program') return n;
  }
  return n;
}

/**
 * Remove an object property: from the comma after the one before it (the object's brace for the first) to its own
 * comma, so the ranges of several removed properties never overlap and the layout around the rest stays.
 */
function removeProperty(s: MagicString, mod: Mod, props: N[], prop: N, object: N): void {
  const i = props.indexOf(prop);
  const end = afterComma(mod.text, prop.end);
  // The last one, written without a trailing comma: the comma before it goes, so none is left dangling.
  if (i > 0 && i === props.length - 1 && end === prop.end) s.remove(props[i - 1].end, prop.end);
  else s.remove(i > 0 ? afterComma(mod.text, props[i - 1].end) : object.start + 1, end);
}

function lineStartIfOwnLine(text: string, offset: number): number {
  const start = text.lastIndexOf('\n', offset - 1) + 1;
  return /^[ \t]*$/.test(text.slice(start, offset)) ? start : offset;
}

function afterComma(text: string, offset: number): number {
  const m = /^\s*,/.exec(text.slice(offset));
  return m ? offset + m[0].length : offset;
}

/**
 * Take out `const shape = v.外形` (or `const { 外形: shape } = v`) once every read through it reads the values directly:
 * the declarator, or the whole statement when all its declarators go.
 */
function removeDeclarators(s: MagicString, mod: Mod, declarators: N[]): void {
  const byDeclaration = new Map<N, N[]>();
  for (const declarator of new Set(declarators)) {
    const declaration = mod.parents.get(declarator);
    if (declaration?.type !== 'VariableDeclaration') continue;
    byDeclaration.set(declaration, [...(byDeclaration.get(declaration) ?? []), declarator]);
  }
  for (const [declaration, gone] of byDeclaration) {
    const list = declaration.declarations as N[];
    if (gone.length === list.length) {
      const start = lineStartIfOwnLine(mod.text, declaration.start);
      let end = declaration.end;
      const rest = /^[ \t]*\r?\n/.exec(mod.text.slice(end));
      if (start !== declaration.start && rest) end += rest[0].length;
      s.remove(start, end);
      continue;
    }
    // Each one from the comma before it, or for the first, up to the one after it (never the same text twice).
    for (const declarator of gone) {
      const i = list.indexOf(declarator);
      if (i > 0) s.remove(list[i - 1].end, declarator.end);
      else s.remove(declarator.start, list[i + 1].start);
    }
  }
}

/** Add `name` to the module's import from dialstudio (the one that was dialkit's). */
function addImport(s: MagicString, mod: Mod, name: string, str: (text: string) => string): void {
  const decl = (mod.ast.program.body as N[]).find((st) => st.type === 'ImportDeclaration' && st.importKind !== 'type' && dialkitSource(st.source.value) !== null
    && (st.specifiers as N[]).some((sp) => sp.type === 'ImportSpecifier'));
  if (decl) {
    const specs = (decl.specifiers as N[]).filter((sp) => sp.type === 'ImportSpecifier');
    if (!specs.some((sp) => sp.local.name === name)) s.appendLeft(specs[specs.length - 1].end, `, ${name}`);
    return;
  }
  const vanilla = name.startsWith('create');
  s.prepend(`import { ${name} } from ${str(vanilla ? 'dialstudio/vanilla' : 'dialstudio')};${mod.eol}`);
}
