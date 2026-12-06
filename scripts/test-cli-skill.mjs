// Run after npm run build. `dialstudio install-skill` (Issue #25): installs the companion Skill (skills/dialstudio) into
// the user-level Claude Code skills folder and writes an entry note pointing at it into the global instructions of the
// other agents found (Codex, pi). Always against a temporary HOME, never the real one.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const source = path.join(root, 'skills/dialstudio');
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialstudio-skill-')));

let home;
function freshHome(...dirs) {
  home = fs.mkdtempSync(path.join(scratch, 'home-'));
  for (const dir of dirs) fs.mkdirSync(path.join(home, dir), { recursive: true });
  return home;
}
function run(args, env = {}) {
  // The agents' own overrides are cleared so only the temporary HOME (or what a test sets) decides.
  const base = Object.fromEntries(Object.entries(process.env).filter(([key]) => !['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'PI_CODING_AGENT_DIR'].includes(key)));
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: scratch, encoding: 'utf8', env: { ...base, HOME: home, USERPROFILE: home, ...env } });
  return { code: result.status, out: result.stdout, err: result.stderr };
}
function ok(args, env) {
  const result = run(args, env);
  assert.equal(result.code, 0, `dialstudio ${args.join(' ')} exits 0 (stderr: ${result.err})`);
  assert.equal(result.err, '', 'nothing on stderr');
  return result.out;
}
const read = (...parts) => fs.readFileSync(path.join(...parts), 'utf8');
const skillFiles = fs.readdirSync(source).sort();

let passed = 0;
function test(name, body) {
  body();
  passed++;
  console.log(`  ✓ ${name}`);
}

try {
  test('the Skill source has a SKILL.md named dialstudio with a description', () => {
    const skill = read(source, 'SKILL.md');
    assert.match(skill, /^---\nname: dialstudio\ndescription: \S.*\n---\n/);
  });

  test('installs every Skill file into ~/.claude/skills/dialstudio, and says where', () => {
    freshHome();
    const out = ok(['install-skill']);
    const target = path.join(home, '.claude/skills/dialstudio');
    assert.deepEqual(fs.readdirSync(target).sort(), skillFiles);
    for (const name of skillFiles) assert.equal(read(target, name), read(source, name), name);
    assert.ok(out.includes(`installed the Dialstudio skill for Claude Code in ${target}\n`), out);
  });

  test('writes an entry note into the global instructions of Codex and pi, keeping what was there', () => {
    freshHome('.codex', '.pi/agent');
    fs.writeFileSync(path.join(home, '.codex/AGENTS.md'), '# Mine\n\nKeep this.\n');
    const out = ok(['install-skill']);
    const skill = path.join(home, '.claude/skills/dialstudio/SKILL.md');
    const codex = read(home, '.codex/AGENTS.md');
    assert.ok(codex.startsWith('# Mine\n\nKeep this.\n'), codex);
    assert.ok(codex.includes(skill), `the note points at the installed Skill: ${codex}`);
    const pi = read(home, '.pi/agent/AGENTS.md');
    assert.ok(pi.includes(skill), pi);
    assert.ok(out.includes(`wrote the entry note for Codex in ${path.join(home, '.codex/AGENTS.md')}\n`), out);
    assert.ok(out.includes(`wrote the entry note for pi in ${path.join(home, '.pi/agent/AGENTS.md')}\n`), out);
  });

  test('running it again replaces the Skill and the notes instead of adding a second copy', () => {
    freshHome('.codex');
    ok(['install-skill']);
    const target = path.join(home, '.claude/skills/dialstudio');
    fs.writeFileSync(path.join(target, 'stale.md'), 'from an older version');
    fs.appendFileSync(path.join(home, '.codex/AGENTS.md'), '\nAfter.\n');
    const before = read(home, '.codex/AGENTS.md');
    ok(['install-skill']);
    assert.deepEqual(fs.readdirSync(target).sort(), skillFiles, 'a file the Skill no longer has goes');
    assert.equal(read(home, '.codex/AGENTS.md'), before, 'the note is rewritten in place, once');
    assert.equal(read(home, '.codex/AGENTS.md').split('<!-- dialstudio:begin -->').length, 2);
  });

  test('an agent that is not set up is skipped, not created', () => {
    freshHome();
    const out = ok(['install-skill']);
    assert.ok(!fs.existsSync(path.join(home, '.codex')));
    assert.ok(!fs.existsSync(path.join(home, '.pi')));
    assert.ok(out.includes(`skipped Codex: no ${path.join(home, '.codex')}\n`), out);
    assert.ok(out.includes(`skipped pi: no ${path.join(home, '.pi/agent')}\n`), out);
  });

  test('follows CLAUDE_CONFIG_DIR and CODEX_HOME', () => {
    freshHome();
    const claude = path.join(home, 'claude-config');
    const codex = path.join(home, 'codex-home');
    fs.mkdirSync(codex);
    ok(['install-skill'], { CLAUDE_CONFIG_DIR: claude, CODEX_HOME: codex });
    assert.ok(fs.existsSync(path.join(claude, 'skills/dialstudio/SKILL.md')));
    assert.ok(read(codex, 'AGENTS.md').includes(path.join(claude, 'skills/dialstudio/SKILL.md')));
    assert.ok(!fs.existsSync(path.join(home, '.claude')));
  });

  test('refuses to replace a skill folder of the same name that is not Dialstudio, and writes nothing', () => {
    freshHome('.codex');
    const target = path.join(home, '.claude/skills/dialstudio');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'SKILL.md'), '---\nname: something-else\n---\n');
    const result = run(['install-skill']);
    assert.equal(result.code, 1);
    assert.equal(result.err, `error: ${target} holds another skill (something-else); move it away first\n`);
    assert.equal(read(target, 'SKILL.md'), '---\nname: something-else\n---\n');
    assert.ok(!fs.existsSync(path.join(home, '.codex/AGENTS.md')));
  });

  test('the numbers the Skill quotes are the ones the command line enforces', () => {
    const skill = read(source, 'SKILL.md');
    const rules = read(root, 'src/cli/rules.ts');
    const limits = read(root, 'src/label-limits.ts');
    const constant = (text, name) => Number(text.match(new RegExp(`${name} = (\\d+)`))[1]);
    const limit = (kind) => Number(limits.match(new RegExp(`\\n  ${kind}: (\\d+),`))[1]);
    assert.ok(skill.includes(`at most ${constant(rules, 'MAX_CONTROLS_PER_SECTION')} controls and a Subject at most ${constant(rules, 'MAX_SECTIONS_PER_SUBJECT')} Sections`), 'capacity');
    assert.equal(new Set(['control', 'section', 'subject', 'option'].map(limit)).size, 1, 'the Skill states one number for these four');
    assert.ok(skill.includes(`control, Section, Subject and option ${limit('control')}; action button ${limit('button')}; a pair's value name ${limit('valueName')}`), 'label limits');
  });

  console.log(`✓ install-skill: ${passed} passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
