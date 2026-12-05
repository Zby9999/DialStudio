// npm run appearance:write — the checkpoint of #50: write the 工作台外观 Subject's current values into
// src/styles/theme.css as the design variables' values, so they become the look everywhere. The Subject's defaults
// are read from theme.css, so afterwards they equal the values and the showcase looks the same as before.
//
//   npm run appearance:write [-- --values <appearance.json>] [--theme <theme.css>]
//
// Defaults: showcase/dialstudio/works/default/appearance.json and src/styles/theme.css. Rebuild (npm run build, or
// npm run showcase) to see theme.css in the showcase.
import fs from 'node:fs';
import path from 'node:path';
import { APPEARANCE, readTheme, writeTheme, type AppearanceValues } from './src/appearance';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
  const i = args.indexOf(name);
  return path.resolve(i === -1 ? fallback : args[i + 1]);
};
const valuesFile = option('--values', path.join(root, 'showcase/dialstudio/works/default/appearance.json'));
const themeFile = option('--theme', path.join(root, 'src/styles/theme.css'));

const css = fs.readFileSync(themeFile, 'utf8');
const before = readTheme(css);
const kept = (JSON.parse(fs.readFileSync(valuesFile, 'utf8')) as { values?: Record<string, unknown> }).values ?? {};
const values: AppearanceValues = {};
for (const { key } of APPEARANCE) {
  const value = kept[key];
  if (value !== undefined && typeof value === typeof before[key]) values[key] = value as string | number;
}
const changed = Object.keys(values).filter((key) => values[key] !== before[key]);
fs.writeFileSync(themeFile, writeTheme(css, values));
console.log(changed.length
  ? `${path.relative(root, themeFile)}: ${changed.length} variable(s) written: ${changed.map((key) => `${key} ${before[key]} → ${values[key]}`).join(', ')}`
  : `${path.relative(root, themeFile)}: already has every value`);
