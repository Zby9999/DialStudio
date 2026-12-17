// The one source host behind Save changes, shared by every way of running it: the Vite plugin
// (dialstudio/vite) and the standalone writer (dialstudio/next, dialstudio/webpack, the `dialstudio` CLI).
// What differs stays with each: where candidate files come from (Vite's module graph, or a
// capped directory walk) and how a non-relative import resolves (Vite's resolver for its
// aliases, or tsconfig/jsconfig paths). Everything else is here, once:
//   - which files may be read or written: source types only, real paths contained in a root,
//     never node_modules, dot-directories, build output or caches;
//   - the request from the page, checked shape first;
//   - check every file, then write: a refusal costs no partial write, and a file that changed
//     on disk since it was read is refused;
//   - the reply (paths relative to the project) and the terminal lines.
import fs from 'node:fs';
import path from 'node:path';
import { checkRuleEdit, checkSettled } from './seed-rules';
import { publishSubjects } from '../writer/subject-publication';
import { loadStudio } from '../studio/manifest';
import { applyToSource, isNum, isObj } from '../source';
import type { ApplyEdit, ApplyRequest, ApplyResult, ApplyResultEntry, SourceHost } from '../source';

export { isNum, isObj };

/** What the core can parse; declaration files hold no calls. */
export const SOURCE_FILE = /\.(?:[mc]?[jt]sx?|vue|svelte|html?)$/i;
export const DECLARATION_FILE = /\.d\.[mc]?ts$/i;
/** Files a page can declare a panel in that the core does not parse: their script is not plain JS or a <script> block. */
export const UNSUPPORTED_SOURCE = /\.(?:astro|mdx|md|marko|hbs|pug|njk|liquid|php|erb)$/i;
export const SUPPORTED_TYPES = '.js, .jsx, .ts, .tsx, .mjs, .cjs, .mts, .cts, .svelte, .vue or .html';
export const LIMITS = { name: 500, path: 500, type: 40, edits: 2000, defaults: 5000, options: 1000, bytes: 4_000_000 };
/** No project source file is this large; a larger one is not read. */
const MAX_FILE_BYTES = 2_000_000;

export type Reply = { error?: string; results?: ApplyResultEntry[]; site?: { file: string; line: number } };
export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}
export const consoleLogger: Logger = {
  info: (message) => console.log(message),
  warn: (message) => console.warn(message),
  error: (message) => console.error(message),
};

// ---------- on and off: one vocabulary for every entry point ----------

export const SAVE_ENV = 'DIALKIT_SAVE';

/**
 * Why saving is off, or null when it is on. `DIALKIT_SAVE` (0/false/off, any case) wins over the option, so one
 * developer can turn it off without touching shared config. `optionName` is how the caller spells `save: false`.
 */
export function saveOffReason(option: boolean | undefined, optionName: string, env: string | undefined = process.env[SAVE_ENV]): string | null {
  if (env !== undefined && /^(?:0|false|off)$/i.test(env.trim())) return `${SAVE_ENV}=${env.trim()}`;
  return option === false ? optionName : null;
}
export const saveOnLine = (detail: string) => `[dialstudio] Save changes is on: ${detail}`;
export const saveOffLine = (why: string) => `[dialstudio] Save changes is off (${why}); the panel offers Copy prompt only.`;

// ---------- which files ----------

/** 127.0.0.0/8, ::1, and their IPv4-mapped IPv6 forms. */
export function isLoopback(address: string | undefined): boolean {
  if (!address) return false;
  const v4 = address.replace(/^::ffff:/i, '');
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v4) || address === '::1' || /^0{0,4}(:0{0,4}){6}:0{0,3}1$/.test(address);
}

export const realpath = (file: string): string | null => {
  try {
    return fs.realpathSync(file);
  } catch {
    return null;
  }
};

/** `file` is strictly below `dir`. */
export const inside = (dir: string, file: string) => {
  const rel = path.relative(dir, file);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
};

export interface ProjectRules {
  /** The project root. Replies show paths relative to it. */
  root: string;
  /** Further roots files may live under (Vite: the workspace root above a framework's source folder or a monorepo app). */
  extraRoots?: Array<string | null | undefined>;
  /** Directories never read or written, absolute or relative to root (build output, caches, public files). */
  exclude?: Array<string | false | null | undefined>;
  /** Directory names skipped at any depth, besides node_modules and dot-directories (the standalone host's build-output names). */
  skipNames?: ReadonlySet<string>;
}

export interface ProjectFiles {
  root: string;
  realRoot: string;
  /** A directory name that is never entered (node_modules, dot-directories, skipNames). */
  skipDir(name: string): boolean;
  /** An excluded directory, by real path. */
  isExcluded(dir: string): boolean;
  /**
   * A file this host may read and write: an absolute path whose real path (symlinks resolved) is a regular file of a
   * source type, inside a root, outside every excluded directory, and under no skipped directory. `anyType` drops the
   * type check (to find files of types the core cannot parse).
   */
  isProjectFile(file: string, anyType?: boolean): boolean;
}

export function projectFiles(rules: ProjectRules): ProjectFiles {
  const resolveDir = (dir: string) => realpath(path.resolve(rules.root, dir)) ?? path.resolve(rules.root, dir);
  // Containment is decided on real paths: a symlink inside the project may point anywhere.
  const realRoot = resolveDir(rules.root);
  const roots = [...new Set([realRoot, ...(rules.extraRoots ?? []).filter((dir): dir is string => !!dir).map(resolveDir)])];
  const excluded = (rules.exclude ?? []).filter((dir): dir is string => !!dir).map(resolveDir).filter((dir) => !roots.includes(dir));
  const skipNames = rules.skipNames ?? new Set<string>();
  const skipDir = (name: string) => name === 'node_modules' || name.startsWith('.') || skipNames.has(name);
  const isExcluded = (dir: string) => excluded.some((ex) => dir === ex || inside(ex, dir));
  const typeOk = (file: string) => SOURCE_FILE.test(file) && !DECLARATION_FILE.test(file);
  return {
    root: rules.root,
    realRoot,
    skipDir,
    isExcluded,
    isProjectFile(file, anyType = false) {
      if (!path.isAbsolute(file) || (!anyType && !typeOk(file))) return false;
      const target = realpath(file);
      const within = target ? roots.find((dir) => inside(dir, target)) : undefined;
      if (!target || !within || isExcluded(target)) return false;
      if (!anyType && !typeOk(target)) return false;
      // node_modules, dot-directories (.git, .svelte-kit, .nuxt, .next, ...) and build output hold nothing to write.
      if (path.relative(within, target).split(/[\\/]/).slice(0, -1).some(skipDir)) return false;
      try {
        const stat = fs.statSync(target);
        return stat.isFile() && stat.size <= MAX_FILE_BYTES;
      } catch {
        return false;
      }
    },
  };
}

interface ImportCheck {
  target: string | null;
  specifier: string;
  importer: string;
  verify(current: string | null): void;
}

/** What each host supplies; the rules above judge everything it returns. */
export interface HostSource {
  /** Files that may hold the call site, before the project-file rules. Never paths from the page. */
  candidates(): string[] | Promise<string[]>;
  /** Files of types the core cannot parse (.astro, .mdx, ...) the host knows of, to explain an unfound panel. */
  unsupported?(): Iterable<string>;
  /** Resolve an import specifier to a file; the result still has to be a project file. */
  resolve(specifier: string, importer: string): string | null | Promise<string | null>;
  /** Check disk resolution immediately before publication, after any asynchronous work. */
  checkImports?(imports: ImportCheck[]): void;
  /** A plugin resolver can await its own hooks under the project guard. */
  checkAsyncImports?(imports: ImportCheck[]): Promise<void>;
}

export type WritingHost = SourceHost & {
  files: ProjectFiles;
  /** Vite resolves through asynchronous plugins, before the final synchronous checks. */
  checkAsyncImports?(outputs: { file: string }[]): Promise<void>;
  /** Recheck the scan's inputs as well as every output before the first write. */
  checkSources(outputs: { file: string }[]): void;
  /** Why `file` must not be written now (null: it may): read by this request, still a project file, unchanged since. */
  writable(file: string): string | null;
  /** Project files of a type the core cannot parse whose text names the panel next to a DialKit import. */
  unsupportedDeclaring(name: string): string[];
};

export function createSourceHost(files: ProjectFiles, source: HostSource): WritingHost {
  const texts = new Map<string, string>();
  const dependencies = new Set<string>();
  const imports: ImportCheck[] = [];
  const { checkAsyncImports } = source;
  const inputs = (outputs: { file: string }[]) => new Set([...dependencies, ...outputs.map(edit => edit.file)]);
  const relevant = (files: Set<string>) => imports.filter(({ importer, target }) =>
    files.has(importer) || (target && files.has(target)));
  return {
    files,
    checkAsyncImports: checkAsyncImports && (outputs => checkAsyncImports(relevant(inputs(outputs)))),
    async candidates() {
      return [...new Set(await source.candidates())].filter((file) => files.isProjectFile(file));
    },
    read(file) {
      if (!files.isProjectFile(file)) return null;
      // A later candidate may already have been parsed through an import.
      // Its first read must stay the baseline through publication.
      const previous = texts.get(file);
      if (previous !== undefined) return previous;
      try {
        const text = fs.readFileSync(file, 'utf8');
        texts.set(file, text);
        return text;
      } catch {
        return null;
      }
    },
    async resolve(specifier, importer) {
      try {
        const file = await source.resolve(specifier, importer);
        const target = file && files.isProjectFile(file) ? file : null;
        const resolved = target && realpath(target);
        // An alias, symlink or earlier extension candidate can redirect an
        // import without changing either module's contents.
        imports.push({ specifier, importer, target, verify(current) {
          const next = current && files.isProjectFile(current) ? current : null;
          if (next !== target || (next && realpath(next) !== resolved)) {
            throw new Error(`Import ${JSON.stringify(specifier)} in ${relative(files, importer)} resolves differently on disk. Try again.`);
          }
        } });
        return target;
      } catch {
        return null;
      }
    },
    dependOn(file) {
      dependencies.add(file);
    },
    checkSources(outputs) {
      const filesToCheck = inputs(outputs);
      source.checkImports?.(relevant(filesToCheck));
      for (const file of filesToCheck) {
        const why = this.writable(file);
        if (why) throw new Error(`${relative(files, file)} can't be written (${why}); run the command again`);
      }
    },
    writable(file) {
      const before = texts.get(file);
      if (before === undefined) return 'not a file this request read';
      if (!files.isProjectFile(file)) return 'not a project source file';
      try {
        if (fs.readFileSync(file, 'utf8') !== before) return 'it changed on disk while saving';
      } catch (error) {
        return (error as NodeJS.ErrnoException).code ?? (error as Error).message;
      }
      return null;
    },
    unsupportedDeclaring(name) {
      const found = new Set<string>();
      for (const file of source.unsupported?.() ?? []) {
        if (SOURCE_FILE.test(file) || !UNSUPPORTED_SOURCE.test(file) || !files.isProjectFile(file, true)) continue;
        try {
          const text = fs.readFileSync(file, 'utf8');
          if (/['"]dialstudio(?:\/[^'"]*)?['"]/.test(text) && [`'${name}'`, `"${name}"`, `\`${name}\``].some((quoted) => text.includes(quoted))) found.add(file);
        } catch {
          // unreadable: nothing to say about it
        }
      }
      return [...found];
    },
  };
}

// ---------- one save: run the core, check every file, write, reply ----------

/**
 * Runs one checked request and writes the result. Every file is checked before any is written, so a refusal costs
 * no partial write. Synchronous from the first write to the returned reply, so a caller that sends the reply in the
 * same tick gets it out before any file watcher reacts (the page marks the values saved before the hot update).
 */
export async function saveRequest(request: ApplyRequest, host: WritingHost, logger: Logger, work?: unknown): Promise<Reply> {
  // Legacy clients have no selection. A named page keeps the identity it
  // mounted with, even if the same address is still used by another Work.
  const checkWork = () => {
    if (request.kind === 'panel') checkSettled(host.files.root, work, request.id);
    if (work === undefined) return;
    if (typeof work !== 'string' || !loadStudio(host.files.root, { required: true }).works.some(entry => entry.id === work)) {
      throw new Error(`Work ${JSON.stringify(work)} is no longer listed.`);
    }
  };
  const checkRules = (edit: ApplyEdit) => checkRuleEdit(host.files.root, work, request.id, edit);
  let result: ApplyResult;
  try {
    checkWork();
    result = await applyToSource(request, host, checkRules);
    checkWork();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`[dialstudio] Save changes failed for "${request.name}": ${message}`);
    return { error: message };
  }

  // A panel declared in a file type the core cannot parse is reported as such, not as "not found".
  if (result.files.length === 0 && result.results.length && result.results.every((entry) => entry.status === 'skipped' && entry.reason?.startsWith('no '))) {
    const unsupported = host.unsupportedDeclaring(request.name);
    if (unsupported.length) {
      const where = unsupported.map((file) => relative(host.files, file)).join(', ');
      const reason = `"${request.name}" looks declared in ${where}, a file type DialKit cannot save into; move the config to a ${SUPPORTED_TYPES} file to save it`;
      result = { ...result, results: result.results.map((entry) => ({ ...entry, reason })) };
    }
  }

  const failedFiles = new Map<string, string>();
  const written = new Set<string>();
  if (result.files.length) {
    try {
      await publishSubjects(host.files.realRoot, async () => {
        if (host.checkAsyncImports) await host.checkAsyncImports(result.files);
        checkWork();
        host.checkSources(result.files);
        for (const edit of request.edits) {
          if (edit.control.type === 'seedRules' && result.results.some(r => r.path === edit.path && r.status === 'written')) checkRules(edit);
        }
        for (const { file, text } of result.files) {
          fs.writeFileSync(file, text);
          written.add(file);
        }
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      for (const { file } of result.files) if (!written.has(file)) failedFiles.set(file, reason);
    }
  }
  const results = result.results.map((entry): ApplyResultEntry => {
    const { touched, ...shown } = entry;
    const touchedFiles = touched ?? (entry.file ? [entry.file] : []);
    const failed = entry.status === 'written' ? touchedFiles.filter((file) => failedFiles.has(file)) : [];
    if (!failed.length) return relativeEntry(shown, host.files);
    const landed = touchedFiles.filter((file) => written.has(file));
    const reason = failed.map((file) => `couldn't write ${file} (${failedFiles.get(file)})`).join('; ') + (landed.length ? `; its change to ${landed.join(', ')} was written` : '');
    return relativeEntry({ path: entry.path, status: 'skipped', reason }, host.files);
  });
  const site = result.site && { file: relative(host.files, result.site.file), line: result.site.line };
  logger.info(`[dialstudio] ${describe(results, site?.file)}`);
  return { results, site };
}

/** The per-save terminal line: `saved 2 values to src/App.tsx`, then what was skipped and why. */
export function describe(results: ApplyResultEntry[], siteFile: string | undefined): string {
  const written = results.filter((entry) => entry.status === 'written');
  const skipped = results.filter((entry) => entry.status === 'skipped');
  const files = [...new Set(written.map((entry) => entry.file).filter(Boolean))];
  const where = files.join(', ') || siteFile;
  const parts = [`saved ${written.length} value${written.length === 1 ? '' : 's'}${where ? ` to ${where}` : ''}`];
  if (skipped.length) parts.push(`skipped ${skipped.map((entry) => `${entry.path} (${entry.reason})`).join(', ')}`);
  return parts.join(' · ');
}

/**
 * Relative to the project root (given or real, since the host hands the core real paths); a workspace file outside
 * it reads `../packages/ui/Panel.tsx` rather than an absolute path.
 */
function relative(files: ProjectFiles, file: string): string {
  const posix = (rel: string) => rel.split(path.sep).join('/');
  for (const base of [files.root, files.realRoot]) {
    const rel = path.relative(base, file);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return posix(rel);
  }
  const rel = path.relative(files.realRoot, file);
  return rel && !path.isAbsolute(rel) ? posix(rel) : file;
}

/** Paths in reasons and notes are shown relative to the project root, as in the rest of the reply. */
function relativeEntry(entry: ApplyResultEntry, files: ProjectFiles): ApplyResultEntry {
  const prefixes = [...new Set([files.root, files.realRoot])].map((dir) => dir.replace(/\/?$/, '/'));
  const strip = (text: string | undefined) => prefixes.reduce((out, prefix) => out?.split(prefix).join(''), text);
  return {
    ...entry,
    file: entry.file && relative(files, entry.file),
    reason: strip(entry.reason),
    note: strip(entry.note),
  };
}

// ---------- the request comes from the page: check its whole shape ----------

const UNSAFE_SEGMENT = /(^|\.)(__proto__|prototype|constructor)(\.|$)/;
const isPath = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= LIMITS.path && !UNSAFE_SEGMENT.test(value);
const isOptionalNumber = (value: unknown) => value === undefined || isNum(value);

/** Shape only: which control types exist and what each accepts is the core's validate(), per edit. */
function parseControl(value: unknown): ApplyEdit['control'] | string {
  if (!isObj(value) || typeof value.type !== 'string' || value.type.length > LIMITS.type) return 'control type is not a string';
  if (![value.min, value.max, value.step].every(isOptionalNumber)) return 'control range is not numeric';
  if (value.options !== undefined && (!Array.isArray(value.options) || value.options.length > LIMITS.options)) return 'control options are not a list';
  if (value.placeholder !== undefined && typeof value.placeholder !== 'string') return 'placeholder is not a string';
  if (value.pair !== undefined && !isPath(value.pair)) return 'pair is not a key';
  const { type, min, max, step, options, placeholder, pair } = value;
  return { type, min, max, step, options, placeholder, ...(pair === undefined ? {} : { pair }) } as ApplyEdit['control'];
}

/** The page's request, or why it is refused. */
export function parseRequest(value: unknown): ApplyRequest | string {
  if (!isObj(value)) return 'not an object';
  let size: number;
  try {
    size = JSON.stringify(value).length;
  } catch {
    return 'not serializable';
  }
  if (size > LIMITS.bytes) return 'too large';
  if (value.kind !== 'panel' && value.kind !== 'timeline') return 'unknown kind';
  if (typeof value.name !== 'string' || value.name.length > LIMITS.name) return 'name is not a string';
  if (value.id !== undefined && (typeof value.id !== 'string' || value.id.length > LIMITS.name)) return 'id is not a string';
  if (!isObj(value.defaults)) return 'defaults are not an object';
  const defaultKeys = Object.keys(value.defaults);
  if (defaultKeys.length > LIMITS.defaults || !defaultKeys.every(isPath)) return 'defaults have invalid paths';
  if (!Array.isArray(value.edits) || value.edits.length > LIMITS.edits) return 'edits are not a list';
  const edits: ApplyEdit[] = [];
  for (const edit of value.edits) {
    if (!isObj(edit) || !isPath(edit.path)) return 'an edit has no valid path';
    if (!('value' in edit)) return `edit ${edit.path} has no value`;
    const control = parseControl(edit.control);
    if (typeof control === 'string') return `edit ${edit.path}: ${control}`;
    edits.push({ path: edit.path, value: edit.value, expected: edit.expected, control });
  }
  return {
    kind: value.kind,
    name: value.name,
    ...(value.id !== undefined ? { id: value.id as string } : {}),
    defaults: value.defaults,
    edits,
  };
}
