// What the writers and their browser clients agree on. Imports nothing, so the browser
// build stays tiny and the Node build can share it.

/** `globalThis[Symbol.for(SOURCE_WRITER_KEY)]` holds the page's writer while one is connected (see src/source-writer.ts). */
export const SOURCE_WRITER_KEY = 'dialkit.sourceWriter';
/** Dispatched on `window` whenever a writer appears or goes away. */
export const SOURCE_WRITER_EVENT = 'dialkit:source-writer';

/**
 * The one value a page needs to reach the standalone writer: `"<port>:<token>"`, or `"<port>"` for a writer that
 * runs without a token (bare CLI, pinned to one origin). Bundlers inline it as `process.env.DIALKIT_WRITER`:
 * withDialKit() sets it through Next's `env`, the webpack plugin defines it, `mallestudio -- <dev command>` puts it in
 * the command's environment (for a bundler that inlines it).
 */
export const WRITER_ENV = 'DIALKIT_WRITER';
export const TOKEN_HEADER = 'x-dialkit-token';
export const APPLY_PATH = '/apply';
export const PING_PATH = '/ping';
/** Same limit the page's request is checked against (LIMITS.bytes in src/host/shared.ts), plus room for the envelope. */
export const MAX_BODY = 4_100_000;

export interface WriterConfig {
  port: number;
  token: string | null;
}

export function parseWriterConfig(value: unknown): WriterConfig | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{1,5})(?::([A-Za-z0-9_-]{16,128}))?$/.exec(value.trim());
  if (!m) return null;
  const port = Number(m[1]);
  if (port < 1 || port > 65535) return null;
  return { port, token: m[2] ?? null };
}

export function formatWriterConfig(config: WriterConfig): string {
  return config.token ? `${config.port}:${config.token}` : String(config.port);
}

/** localhost, *.localhost, 127.0.0.0/8, [::1]: the hostnames a page may have for the writer to accept it. */
export function isLoopbackHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  return h === 'localhost' || h.endsWith('.localhost') || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) || h === '::1' || /^0{0,4}(:0{0,4}){6}:0{0,3}1$/.test(h);
}

// ---------- Subject files: where current values are kept (docs/adr/0002) ----------

/** `globalThis[Symbol.for(SUBJECT_FILES_KEY)]` holds the page's bridge to its Subject files (SubjectFileBridge in the store). */
export const SUBJECT_FILES_KEY = 'dialstudio.subjectFiles';
/** A live page can undo this many previous value changes. */
export const VALUE_HISTORY_LIMIT = 200;
/**
 * Page → dev server: keep a Subject's file. Data: `{ work, from, subject, text, base }`, `from` naming the page and
 * `base` the text the page expects the file to hold (null: no file); a write whose base is out of date is refused.
 */
export const SUBJECT_WRITE_EVENT = 'dialstudio:subject-write';
/** Dev server → pages: a Subject's file changed. Data: `{ work, from, subject, text }`: `from` names the page that wrote it, or null for an external change. A deletion has null text. Live CLI changes also carry a shared `commandId` and the file modification time `writtenAt`. */
export const SUBJECT_CHANGED_EVENT = 'dialstudio:subject-changed';
/**
 * Page → dev server, each time the page's change channel connects: send me every Subject file as it is now. Data:
 * `{ work, from }`. A change made between the page reading the files and the channel connecting went out to the
 * pages connected then, not to this one (issue #54); the answer catches it up. Answered after every write the page
 * sent before asking has landed, so the answer is never older than what the page knows.
 */
export const SUBJECT_SYNC_EVENT = 'dialstudio:subject-sync';
/**
 * Dev server → the page that asked: `{ work, to, files }`, `to` the asking page's id and `files` every Subject file
 * of the work by Subject, as `{ text, writtenAt }` (compact text, mtime). A Subject the page knows that is missing
 * here has no file any more; `text` null is a file that is there but not a Subject file (half-saved), which the page
 * leaves as it has it.
 */
export const SUBJECT_SNAPSHOT_EVENT = 'dialstudio:subject-snapshot';
/** The folder at the project root holding every work's Subject files. */
export const STUDIO_DIR = 'dialstudio';
/** The Work used when the page has no explicit selection. */
export const DEFAULT_WORK = 'default';
/** A Subject or work key that is also a safe file name. */
export const FILE_KEY = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
/** The largest Subject file the dev server writes. */
export const MAX_SUBJECT_FILE = 1_000_000;

/**
 * One control as the page's code declares it, mirrored into the Subject file (`declared.controls`) every time
 * the page writes it, so `mallestudio list|get|set` can check values without the page. The code stays the
 * source: the page rewrites this whenever the declaration changes. Buttons have no entry. Labels are not here:
 * they are data, in the file's `structure` (src/store/structure.ts, docs/adr/0003).
 */
export type DeclaredControl = {
  type: 'slider' | 'seed' | 'toggle' | 'transition' | 'select' | 'color' | 'image' | 'text' | 'pair';
  rules?: import('../seed').SeedRules;
  hasDerive?: true;
  ruleVersion?: 1;
  allowedTokens?: string[];
  min?: number;
  max?: number;
  step?: number;
  /** select and image. */
  options?: (string | { value: string; label: string })[];
  /**
   * pair: its two value keys, in order (their values and defaults are under those keys in the file), and each one's
   * [min, max, step]; `lock` when a lock is declared, its starting state (the lock's current state is the pair's own
   * value).
   */
  keys?: [string, string];
  ranges?: [number, number, number][];
  lock?: 'locked' | 'unlocked';
  /**
   * color: the names of the page's color tokens it offers, as the page last had them (Ticket #23). What
   * `mallestudio set` checks a token against when no browser is open.
   */
  tokens?: string[];
};

/**
 * One entry of `retired` in a Subject file (issue #74), under its value key: a tuned value whose control left the
 * code, kept with the default it was tuned from and the declaration it had then (for a pair's value, a slider over
 * its own range, with `pair` naming the pair; for a pair's lock, the pair). It applies to nothing and the sidebar does
 * not show it. When the code declares a control of that key and type again, the value comes back and the entry goes.
 * Only `mallestudio discard` deletes an entry otherwise.
 */
export type RetiredValue = {
  value: unknown;
  default?: unknown;
  control?: DeclaredControl;
  pair?: string;
};

/** `declared` in a Subject file: the Subject's label (declared in code with its key) and its controls by key, in declaration order. */
export type DeclaredSubject = {
  label: string;
  controls: Record<string, DeclaredControl>;
};
