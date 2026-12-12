import fs from 'node:fs';
import path from 'node:path';

// Use the same config names for init, migration edits and plugin setup instructions.
const files = {
  vite: ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'].map((ext) => `vite.config.${ext}`),
  next: ['ts', 'mts', 'js', 'mjs', 'cjs'].map((ext) => `next.config.${ext}`),
};

export function findConfig(dir: string, kind: keyof typeof files): string | null {
  for (const name of files[kind]) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

export function configKind(file: string): keyof typeof files | null {
  const name = path.basename(file);
  return files.vite.includes(name) ? 'vite' : files.next.includes(name) ? 'next' : null;
}
