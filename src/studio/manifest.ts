import fs from 'node:fs';
import path from 'node:path';
import { WORKBENCH_PATH } from '../workbench/protocol';
import { DEFAULT_WORK, FILE_KEY, STUDIO_DIR } from '../writer/protocol';
import { parseAspect } from './aspect';
import type { StudioManifest, StudioWork } from './types';
export type { StudioManifest, StudioWork } from './types';

function directory(parent: string, name: string): string {
  const dir = path.join(parent, name);
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) throw new Error(`${dir} must be a directory, not a file or symlink`);
  return dir;
}

function checkId(id: string) {
  if (typeof id !== 'string' || !FILE_KEY.test(id) || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(id)) {
    throw new Error(`invalid Work id ${JSON.stringify(id)}`);
  }
}

/** Check each existing component again at the point of use. A Work may have no files yet. */
export function workDirectory(root: string, id: string): string {
  checkId(id);
  const works = directory(directory(root, STUDIO_DIR), 'works');
  const dir = directory(works, id);
  if (fs.existsSync(dir) && !fs.readdirSync(works).includes(id)) throw new Error(`Work id "${id}" differs from its directory in case`);
  return dir;
}

function pageUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() !== value || !value.startsWith('/') || value.startsWith('//') || /[\x00-\x1f\x7f\\]/.test(value)) return false;
  // Inspect the path before a URL parser can collapse dot segments. Query and
  // hash belong to the page and can themselves contain arbitrary URLs.
  for (const part of value.split(/[?#]/, 1)[0].split('/')) {
    let decoded;
    try { decoded = decodeURIComponent(part); } catch { return false; }
    if (decoded === '.' || decoded === '..' || decoded.toLowerCase() === WORKBENCH_PATH ||
        /[\x00-\x1f\x7f/\\]|%[a-f\d]{2}/i.test(decoded)) return false;
  }
  return true;
}

export function loadStudio(root: string, { required = false } = {}): StudioManifest {
  try {
    const file = path.join(directory(root, STUDIO_DIR), 'studio.json');
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat) {
      if (required) throw new Error('a selected Work needs a Studio manifest');
      return { works: [] };
    }
    if (!stat.isFile()) throw new Error('expected a regular file, not a directory or symlink');
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(manifest?.works)) throw new Error('expected a works array');
    // Inspect one directory listing for the entire manifest. Looking up each
    // Work separately would scan the full directory on every entry.
    const parent = directory(path.dirname(file), 'works');
    const children = fs.existsSync(parent) ? fs.readdirSync(parent, { withFileTypes: true }) : [];
    const names = new Map(children.map(child => [child.name, child]));
    const folded = new Set(children.map(child => child.name.toLowerCase()));
    const seen = new Set<string>();
    const works = manifest.works.map((entry: Partial<StudioWork> | null, i: number) => {
      const { id, title, url, aspect } = entry ?? {};
      const at = `works[${i}]`;
      if (typeof id !== 'string') throw new Error(`${at}.id must be a Work key`);
      const key = id.toLowerCase();
      if (seen.has(key) || (key === DEFAULT_WORK && id !== key)) throw new Error(`duplicate Work id "${id}" (ignoring case)`);
      seen.add(key);
      checkId(id);
      const existing = names.get(id);
      if (existing && !existing.isDirectory()) throw new Error(`Work "${id}" must be a directory, not a file or symlink`);
      if (!existing && folded.has(key)) throw new Error(`Work id "${id}" differs from its directory in case`);
      if (typeof title !== 'string' || !title.trim()) throw new Error(`${at}.title must be a nonempty string`);
      if (!pageUrl(url)) throw new Error(`${at}.url must be a safe root-relative page path outside the workbench`);
      const work: StudioWork = { id, title: title.trim(), url };
      if (aspect !== undefined) {
        const parsed = parseAspect(aspect);
        if (!parsed) throw new Error(`${at}.aspect must be positive width:height, such as "16:10"`);
        work.aspect = parsed.normalized;
      }
      return work;
    });
    return { works };
  } catch (error) {
    throw new Error(`${STUDIO_DIR}/studio.json: ${error instanceof Error ? error.message : error}`);
  }
}
