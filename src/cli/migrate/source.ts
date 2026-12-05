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

/** The entries Dialstudio has under the same name. */
const ENTRIES = new Set(['', '/styles.css', '/vanilla', '/vanilla/styles.css', '/store', '/timeline']);
const DECLARE = new Set(['useDialKit', 'useDialKitController', 'createDialKit', 'createDialKitController']);
const SOURCE_FILE = /\.(m|c)?(j|t)sx?$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'dialstudio', 'storybook-static']);

/** One place the code declares a panel. */
export type Site = {
  mod: Mod;
  call: N;
  callee: string;
  /** The `id` option, when the code gives it as a literal. */
  id: string | null;
  name: string | null;
  /** The config object when it is a literal (inline, or a const of the same file); null when built at run time. */
  config: N | null;
  /** The const holding the config, when it is not written inline. */
  configBinding: Binding | null;
  options: N | null;
  /** The variable holding the result (`const v = useDialKit(...)`), when there is one. */
  result: Binding | null;
  line: number;
};

/** A read of a value off a site's result: `v.外形.圆角` is `{ path: '外形.圆角', node }`, `node` the outer member. */
type Read = { path: string; node: N; via: N; alias?: Binding };

export type Scan = {
  mods: Mod[];
  sites: Site[];
  /**
   * Code that names DialKit and that the command does not change, for the report: a string such as a localStorage
   * key (`"dialkit:card"`) or a module path, or a vendored copy of DialKit. Comments do not count.
   */
  mentions: { file: string; line: number; text: string }[];
};

/** Every source file of the project (not node_modules, build output, dot-folders or symbolic links). */
function sourceFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(file);
      } else if (entry.isFile() && SOURCE_FILE.test(entry.name) && !/\.d\.(m|c)?ts$/.test(entry.name)) out.push(file);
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

export function scan(root: string): Scan {
  const mods: Mod[] = [];
  const sites: Site[] = [];
  const mentions: Scan['mentions'] = [];
  for (const file of sourceFiles(root)) {
    const text = fs.readFileSync(file, 'utf8');
    if (!/dialkit/i.test(text)) continue;
    if (/[\\/]dialkit[\\/]/i.test(path.relative(root, file))) {
      mentions.push({ file, line: 0, text: 'is a copy of DialKit kept in the project: a page that loads it loads DialKit, not Dialstudio; load dialstudio/vanilla/browser.js in its place' });
      continue;
    }
    let mod: Mod;
    try {
      mod = parseModule(file, text);
    } catch {
      mentions.push({ file, line: 0, text: 'mentions dialkit and could not be read; check it by hand' });
      continue;
    }
    mentions.push(...stringMentions(mod));
    const imports = dialkitImports(mod);
    if (!imports.size && !hasDialkitSource(mod)) continue;
    mods.push(mod);
    sites.push(...findSites(mod, imports));
  }
  return { mods, sites, mentions };
}

/** Strings in the code that name DialKit, other than the module names the command rewrites. */
function stringMentions(mod: Mod): Scan['mentions'] {
  const sources = new Set(sourceNodes(mod));
  const out: Scan['mentions'] = [];
  const visit = (n: N) => {
    const value = n.type === 'StringLiteral' ? n.value : n.type === 'TemplateElement' ? n.value.cooked : null;
    // A name or a key (no spaces) that says dialkit; prose that mentions it is not code that uses it.
    if (typeof value === 'string' && /dialkit/.test(value) && !/\s/.test(value) && !sources.has(n)) {
      const line = lineOf(mod.text, n.start);
      out.push({ file: mod.file, line, text: /^dialkit:/.test(value)
        ? `reads ${JSON.stringify(value)}, where DialKit kept values in the browser; Dialstudio keeps them in Subject files, so this finds nothing new`
        : `mentions ${JSON.stringify(value.length > 60 ? `${value.slice(0, 57)}...` : value)}; check it by hand` });
    }
    for (const c of children(n)) visit(c);
  };
  visit(mod.ast.program);
  return out;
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
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier') {
      const callee = imports.get(n.callee.name);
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
          name: nameNode?.type === 'StringLiteral' ? nameNode.value : null,
          config: literalConfig(mod, configArg),
          configBinding: unwrap(configArg)?.type === 'Identifier' ? lookupBinding(mod, unwrap(configArg)!) : null,
          options: options?.type === 'ObjectExpression' ? options : null,
          result,
          line: lineOf(mod.text, n.start),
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

/** Why the command leaves a literal config as it is, or null when it can change it and every read of it. */
export function untouchable(site: Site, id: string): string | null {
  if (!site.result) return `${id}'s values are handed on without a name to read them by, so its config is not changed`;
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
 * labels. `others` are uses that are not a plain read of a value: the whole object passed on, a destructuring, a
 * computed key.
 */
export function reads(site: Site, paths: Set<string>, folders: Set<string>): { reads: Read[]; others: N[] } {
  const out: Read[] = [];
  const others: N[] = [];
  if (!site.result) return { reads: out, others };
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
  const resolve = (ref: N, prefix: string[], alias?: Binding) => {
    const keys = memberPathOf(mod, ref);
    const full = [...prefix, ...keys];
    for (let n = full.length; n > prefix.length; n--) {
      const candidate = full.slice(0, n).join('.');
      if (paths.has(candidate)) {
        out.push({ path: candidate, node: outer(ref, n - prefix.length), via: ref, alias });
        return true;
      }
    }
    return false;
  };
  const index = refIndex(mod);
  for (const ref of index.refs.get(site.result) ?? []) {
    let prefix: string[] = [];
    let start = ref;
    if (viaValues) {
      const keys = memberPathOf(mod, ref);
      if (keys[0] !== 'values') continue; // a controller's other members (setValue...) stay as they are
      prefix = [];
      start = ref;
      if (resolveValues(ref)) continue;
      others.push(ref);
      continue;
    }
    if (resolve(start, prefix)) continue;
    // `const shape = v.外形`: a folder taken as a whole, read through the alias.
    const keys = memberPathOf(mod, ref);
    const member = keys.length ? outer(ref, keys.length) : null;
    const declarator = member ? mod.parents.get(member) : null;
    if (keys.length && folders.has(keys.join('.')) && declarator?.type === 'VariableDeclarator' && declarator.init === member && declarator.id.type === 'Identifier') {
      const alias = lookupBinding(mod, declarator.id);
      const uses = alias ? index.refs.get(alias) ?? [] : [];
      if (alias && uses.every((use) => resolve(use, keys, alias))) continue;
    }
    others.push(ref);
  }
  return { reads: out, others };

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
};

/** Edits to one module: imports, and each site given an edit. Returns the new text and what it could not do. */
export function rewriteModule(mod: Mod, edits: Map<Site, SiteEdit>, manual: (line: number, text: string) => void): string {
  const s = new MagicString(mod.text);
  const str = quoter(mod);
  for (const node of sourceNodes(mod)) {
    const sub = dialkitSource(node.value)!;
    if (ENTRIES.has(sub)) s.overwrite(node.start + 1, node.end - 1, `dialstudio${sub}`);
    else manual(lineOf(mod.text, node.start), `imports dialkit${sub}, which Dialstudio does not have: use dialstudio (React) or dialstudio/vanilla`);
  }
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
        const replayCall = vanilla ? 'createPlaybarReplay' : 'usePlaybarReplay';
        needsReplay = replayCall;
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
    const aliases = new Set<Binding>();
    for (const read of found.reads) {
      const key = keys.get(read.path);
      if (!key) continue;
      const base = site.result!.id.name;
      s.overwrite(read.node.start, read.node.end, site.callee.startsWith('create') ? `${base}.values.${key}` : `${base}.${key}`);
      if (read.alias) aliases.add(read.alias);
    }
    removeDeclarators(s, mod, aliases);
    for (const other of found.others) manual(lineOf(mod.text, other.start), `${mod.text.slice(other.start, other.end)} is used as a whole here; read each value by its new key instead`);
  }
  if (needsReplay) addImport(s, mod, needsReplay, str);
  return s.toString();
}

/** Strings written the way the module writes its imports: in single quotes when it does. */
function quoter(mod: Mod): (text: string) => string {
  const first = (mod.ast.program.body as N[]).find((st) => st.type === 'ImportDeclaration');
  const single = first ? mod.text[first.source.start] === "'" : false;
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
 * Take out `const shape = v.外形` once every read through it reads the values directly: the declarator, or the whole
 * statement when all its declarators go.
 */
function removeDeclarators(s: MagicString, mod: Mod, aliases: Set<Binding>): void {
  const byDeclaration = new Map<N, N[]>();
  for (const alias of aliases) {
    const declarator = mod.parents.get(alias.id);
    const declaration = declarator && mod.parents.get(declarator);
    if (!declarator || declaration?.type !== 'VariableDeclaration') continue;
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
