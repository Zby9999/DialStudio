// Run after npm run build. Color tokens on the command line (Ticket #23), on a copy of scripts/fixtures/cli-project
// with no browser open: `mallestudio set` sets a color to one of the page's color tokens by name, keeping the reference
// `var(--name)`; the tokens it knows are the ones the page last mirrored into the Subject file
// (`declared.controls.<key>.tokens`); an unknown name, a page with none, and a file the page never wrote them into are
// each refused with a line that says why. `list` shows a color's tokens.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-tokens-')));
const project = path.join(scratch, 'project');
fs.cpSync(path.join(root, 'scripts/fixtures/cli-project'), project, { recursive: true });
const heroPath = path.join(project, 'dialstudio/works/default/hero.json');
const hero = () => JSON.parse(fs.readFileSync(heroPath, 'utf8'));
const setTokens = (tokens) => {
  const file = hero();
  if (tokens === undefined) delete file.declared.controls.tint.tokens;
  else file.declared.controls.tint.tokens = tokens;
  fs.writeFileSync(heroPath, JSON.stringify(file, null, 2) + '\n');
};

function run(args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}
function ok(args) {
  const result = run(args);
  assert.equal(result.code, 0, `mallestudio ${args.join(' ')} exits 0 (stderr: ${result.err})`);
  assert.equal(result.err, '', `mallestudio ${args.join(' ')} prints nothing to stderr`);
  return result.out;
}
function fails(args, message) {
  const before = fs.readFileSync(heroPath, 'utf8');
  const result = run(args);
  assert.equal(result.code, 1, `mallestudio ${args.join(' ')} exits 1 (stdout: ${result.out}, stderr: ${result.err})`);
  assert.equal(result.err, `error: ${message}\n`, `mallestudio ${args.join(' ')} says why`);
  assert.equal(fs.readFileSync(heroPath, 'utf8'), before, `mallestudio ${args.join(' ')} changes nothing`);
}

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  setTokens(['--brand', '--ink']);

  test('set: a color takes a token by its name, and the file keeps the reference', () => {
    assert.equal(ok(['set', 'hero.tint', '--brand']), 'hero.tint "#ff0000" → "var(--brand)"\n');
    assert.equal(hero().values.tint, 'var(--brand)');
  });

  test('set: the reference itself is taken too', () => {
    assert.equal(ok(['set', 'hero.tint', 'var(--ink)']), 'hero.tint "var(--brand)" → "var(--ink)"\n');
    assert.equal(hero().values.tint, 'var(--ink)');
  });

  test('get and list: the reference is the value; list names the tokens a color offers', () => {
    assert.equal(ok(['get', 'hero.tint']), 'hero.tint = "var(--ink)" (default "#ff0000")\n');
    assert.equal(ok(['list', '色调']), 'hero "Hero"\n  section "外观"\n    tint "色调" = "var(--ink)" (default "#ff0000") color tokens --brand|--ink\n');
  });

  test('set: a color of its own still works as before', () => {
    assert.equal(ok(['set', 'hero.tint', '#00ff00']), 'hero.tint "var(--ink)" → "#00ff00"\n');
    assert.equal(hero().values.tint, '#00ff00');
  });

  test('set: a token the page does not have is refused, with the nearest name or the list', () => {
    fails(['set', 'hero.tint', '--brnd'], 'hero.tint: the page has no color token --brnd; did you mean --brand?');
    fails(['set', 'hero.tint', 'var(--zzzzzz)'], 'hero.tint: the page has no color token --zzzzzz (tokens: --brand, --ink)');
  });

  test('set: a page without color tokens, and a file the page never listed them in, are refused', () => {
    setTokens([]);
    fails(['set', 'hero.tint', '--brand'], 'hero.tint: the page has no color tokens (no color variables on its root element)');
    setTokens(undefined);
    fails(['set', 'hero.tint', '--brand'], 'hero.tint: no color tokens known yet; open the page with the dev server once so it lists them');
  });

  test('set: the Work option can also be a literal color token or text', () => {
    setTokens(['--work']);
    ok(['set', 'hero.tint', '--work']);
    assert.equal(hero().values.tint, 'var(--work)');
    ok(['set', '--work=default', '--', 'hero.title', '--work=night']);
    assert.equal(hero().values.title, '--work=night');
    ok(['batch', '--work', 'default', JSON.stringify([['set', '--', 'hero.title', '--work']])]);
    assert.equal(hero().values.title, '--work');
  });

  test('set: --work in a value position survives JSON, later controls and a Work selection', () => {
    setTokens(['--work']);
    ok(['set', 'hero.tint', '#123456']);
    assert.deepEqual(JSON.parse(ok(['set', 'hero.tint', '--work', '--json'])), [
      { path: 'hero.tint', from: '#123456', to: 'var(--work)' },
    ]);
    ok(['set', 'hero.tint', '#abcdef']);
    ok(['set', 'hero.tint', '--work', 'hero.size', '42']);
    assert.equal(hero().values.tint, 'var(--work)');
    assert.equal(hero().values.size, 42);
    ok(['set', 'hero.tint', '--work', '--work', 'default', 'hero.title', '--work', '--json']);
    assert.equal(hero().values.title, '--work');
    ok(['batch', '--work=default', JSON.stringify([['set', 'hero.tint', '--work', 'hero.size', '41']])]);
    assert.equal(hero().values.size, 41);
  });

  console.log(`CLI color tokens: ${passed} checks passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
