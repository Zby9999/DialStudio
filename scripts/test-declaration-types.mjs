// Declarations checked by the type checker (#56): scripts/fixtures/types holds lines that must not compile, each
// marked @ts-expect-error, and their replacements, which must. tsc fails on either a real error or an unused
// directive, so a clean run means every refused declaration is refused and every accepted one accepted.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const tsc = path.join(root, 'node_modules/typescript/bin/tsc');
const result = spawnSync(process.execPath, [tsc, '-p', 'scripts/fixtures/types'], { cwd: root, encoding: 'utf8' });
if (result.status !== 0) {
  console.error(result.stdout, result.stderr);
  process.exit(1);
}
console.log("Declaration types: type: 'pad' is refused in React and vanilla; the pair that replaces it compiles");
