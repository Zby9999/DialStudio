// npm run appearance:save — the checkpoint of #50: save the Appearance Subject's current values (GLOSSARY: Save),
// that is, make them the design variables' values in src/styles/theme.css. The Subject's defaults are read from
// theme.css, so afterwards they equal the values, and the look is the same everywhere theme.css is used.
//
//   npm run appearance:save [-- --values <appearance.json>] [--theme <theme.css>]
//
// Defaults: showcase/dialstudio/works/default/appearance.json and src/styles/theme.css. Rebuild (npm run build, or
// npm run showcase) to see theme.css in the showcase. Only the lines of changed variables change.
import fs from 'node:fs';
import path from 'node:path';
import { keptValues, readTheme, writeTheme } from './src/appearance';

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
const values = keptValues(JSON.parse(fs.readFileSync(valuesFile, 'utf8')), before);
const changed = Object.keys(values).filter((key) => values[key] !== before[key]);
fs.writeFileSync(themeFile, writeTheme(css, values));
console.log(changed.length
  ? `${path.relative(root, themeFile)}: ${changed.length} variable(s) saved: ${changed.map((key) => `${key} ${before[key]} → ${values[key]}`).join(', ')}`
  : `${path.relative(root, themeFile)}: already has every value`);
