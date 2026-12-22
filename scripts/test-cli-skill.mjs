// Run after build. Exercise native discovery and project sync in a temporary HOME.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LABEL_LIMITS, MAX_CONTROLS_PER_SECTION, MAX_SECTIONS_PER_SUBJECT } from '../dist/store/index.js';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'dist/writer/cli.js');
const source = path.join(root, 'skills/mallestudio');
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
  assert.equal(result.code, 0, `mallestudio ${args.join(' ')} exits 0 (stderr: ${result.err})`);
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
  test('the Skill source has a SKILL.md named mallestudio with a description', () => {
    const skill = read(source, 'SKILL.md');
    assert.match(skill, /^---\nname: mallestudio\ndescription: \S.*\n---\n/);
  });

  test('installs native copies for shared discovery, Claude Code and an existing Codex', () => {
    freshHome('.codex');
    const out = ok(['install-skill']);
    for (const base of ['.agents', '.claude', '.codex']) {
      const target = path.join(home, base, 'skills/mallestudio');
      assert.ok(fs.lstatSync(target).isDirectory());
      assert.deepEqual(fs.readdirSync(target).sort(), skillFiles);
      for (const name of skillFiles) assert.equal(read(target, name), read(source, name), name);
      assert.ok(out.includes(`installed: ${target}\n`), out);
    }
  });

  test('writes an entry note into the global instructions of Codex and pi, keeping what was there', () => {
    freshHome('.codex', '.pi/agent');
    fs.writeFileSync(path.join(home, '.codex/AGENTS.md'), '# Mine\n\nKeep this.\n');
    const out = ok(['install-skill']);
    const skill = path.join(home, '.codex/skills/mallestudio/SKILL.md');
    const codex = read(home, '.codex/AGENTS.md');
    assert.ok(codex.startsWith('# Mine\n\nKeep this.\n'), codex);
    assert.ok(codex.includes(skill), `the note points at the installed Skill: ${codex}`);
    const pi = read(home, '.pi/agent/AGENTS.md');
    assert.ok(pi.includes(path.join(home, '.agents/skills/mallestudio/SKILL.md')), pi);
    assert.ok(out.includes(`wrote the entry note for Codex in ${path.join(home, '.codex/AGENTS.md')}\n`), out);
    assert.ok(out.includes(`wrote the entry note for pi in ${path.join(home, '.pi/agent/AGENTS.md')}\n`), out);
  });

  test('running it again replaces the Skill and the notes instead of adding a second copy', () => {
    freshHome('.codex');
    ok(['install-skill']);
    const target = path.join(home, '.claude/skills/mallestudio');
    fs.writeFileSync(path.join(target, 'stale.md'), 'from an older version');
    fs.appendFileSync(path.join(home, '.codex/AGENTS.md'), '\nAfter.\n');
    const before = read(home, '.codex/AGENTS.md');
    ok(['install-skill']);
    assert.deepEqual(fs.readdirSync(target).sort(), skillFiles, 'a file the Skill no longer has goes');
    assert.equal(read(home, '.codex/AGENTS.md'), before, 'the note is rewritten in place, once');
    assert.equal(read(home, '.codex/AGENTS.md').split('<!-- mallestudio:begin -->').length, 2);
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
    assert.ok(fs.existsSync(path.join(claude, 'skills/mallestudio/SKILL.md')));
    assert.ok(read(codex, 'AGENTS.md').includes(path.join(codex, 'skills/mallestudio/SKILL.md')));
    assert.ok(!fs.existsSync(path.join(home, '.claude')));
  });

  test('refuses to replace a skill folder of the same name that is not Dialstudio, and writes nothing', () => {
    freshHome('.codex');
    const target = path.join(home, '.claude/skills/mallestudio');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'SKILL.md'), '---\nname: something-else\n---\n');
    const result = run(['install-skill']);
    assert.equal(result.code, 1);
    assert.equal(result.err, `error: ${target} holds another skill (something-else); move it away first\n`);
    assert.equal(read(target, 'SKILL.md'), '---\nname: something-else\n---\n');
    assert.ok(!fs.existsSync(path.join(home, '.codex/AGENTS.md')));
  });

  test('a foreign shared or Codex Skill blocks every global write', () => {
    for (const base of ['.agents', '.codex']) {
      freshHome('.codex', base + '/skills/mallestudio');
      const file = path.join(home, base, 'skills/mallestudio/SKILL.md');
      const original = '---\ndescription: foreign\n---\nname: mallestudio\n';
      fs.writeFileSync(file, original);
      assert.equal(run(['install-skill']).code, 1);
      assert.equal(read(file), original);
      assert.ok(!fs.existsSync(path.join(home, '.claude')));
      assert.ok(!fs.existsSync(path.join(home, '.codex/AGENTS.md')));
    }
  });

  test('project sync updates a marked block in place and leaves the home directory alone', () => {
    freshHome();
    const args = ['install-skill', '--project'];
    const target = path.join(scratch, '.agents/skills/mallestudio');
    const file = path.join(scratch, 'AGENTS.md');
    fs.writeFileSync(file, 'Before\r\n<!-- mallestudio:begin -->\r\nold\r\n<!-- mallestudio:end -->\r\nAfter');
    ok(args);
    const note = read(file);
    assert.ok(note.startsWith('Before\r\n<!-- mallestudio:begin -->\r\n'));
    assert.ok(note.endsWith('<!-- mallestudio:end -->\r\nAfter'));
    assert.ok(note.includes('.agents/skills/mallestudio/SKILL.md'));
    assert.ok(!note.includes(scratch));
    fs.writeFileSync(path.join(target, 'install.md'), 'stale');
    ok([...args, scratch]);
    for (const name of skillFiles) assert.equal(read(target, name), read(source, name));
    for (const name of skillFiles) assert.equal(read(scratch, '.claude/skills/mallestudio', name), read(source, name));
    assert.match(ok(args), /up to date/);
    assert.equal(read(file), note);
    assert.deepEqual(fs.readdirSync(home), []);
    assert.equal(run([...args, '--typo']).code, 2);
  });

  test('project sync refuses foreign skills, linked paths and incomplete notes before writing', () => {
    const args = ['install-skill', '--project'];
    const dir = freshHome('.agents/skills/mallestudio');
    const file = path.join(dir, '.agents/skills/mallestudio/SKILL.md');
    const foreign = '---\nname: foreign\n---\n';
    fs.writeFileSync(file, foreign);
    assert.equal(run([...args, dir]).code, 1);
    assert.equal(read(file), foreign);
    assert.ok(!fs.existsSync(path.join(dir, 'AGENTS.md')));
    const project = freshHome();
    fs.symlinkSync(dir, path.join(project, '.agents'), 'dir');
    assert.equal(run([...args, project]).code, 1);
    assert.ok(!fs.existsSync(path.join(dir, 'skills')));
    const broken = freshHome();
    fs.writeFileSync(path.join(broken, 'AGENTS.md'), '<!-- mallestudio:begin -->\nKeep');
    assert.equal(run([...args, broken]).code, 1);
    assert.ok(!fs.existsSync(path.join(broken, '.agents')));
  });

  test('case aliases are rejected before global cleanup and global additions survive upgrades', () => {
    freshHome('.codex');
    ok(['install-skill']);
    const claude = path.join(home, '.claude/skills/mallestudio');
    fs.renameSync(path.join(claude, 'SKILL.md'), path.join(claude, 'skill.md'));
    assert.match(run(['install-skill']).err, /rename .*skill\.md to SKILL\.md/);
    assert.equal(read(claude, 'skill.md'), read(source, 'SKILL.md'));
    fs.renameSync(path.join(claude, 'skill.md'), path.join(claude, 'SKILL.md'));
    for (const base of ['.agents', '.codex', '.claude']) {
      const target = path.join(home, base, 'skills/mallestudio');
      fs.mkdirSync(path.join(target, 'references'));
      fs.writeFileSync(path.join(target, 'references/mine.md'), 'mine');
      if (base !== '.claude') fs.writeFileSync(path.join(target, 'mine.md'), 'mine');
      ok(['install-skill']);
      assert.equal(read(target, 'references/mine.md'), 'mine');
      if (base !== '.claude') assert.equal(read(target, 'mine.md'), 'mine');
    }
  });

  test('a foreign project Claude Skill blocks both copies and the project note', () => {
    const dir = freshHome('.claude/skills/mallestudio');
    const file = path.join(dir, '.claude/skills/mallestudio/SKILL.md');
    fs.writeFileSync(file, '---\nname: foreign\n---\n');
    assert.equal(run(['install-skill', '--project', dir]).code, 1);
    assert.ok(!fs.existsSync(path.join(dir, '.agents')));
    assert.ok(!fs.existsSync(path.join(dir, 'AGENTS.md')));
    assert.match(read(file), /name: foreign/);
  });

  test('the numbers the Skill quotes are the ones the command line enforces', () => {
    const skill = read(source, 'SKILL.md');
    const limit = (kind) => LABEL_LIMITS[kind];
    assert.ok(skill.includes(`at most ${MAX_CONTROLS_PER_SECTION} controls and a Subject at most ${MAX_SECTIONS_PER_SUBJECT} Sections`), 'capacity');
    assert.ok(skill.includes(`control ${limit('control')}, option ${limit('option')}, a pair's value name ${limit('valueName')}, Subject ${limit('subject')}, action button ${limit('button')}, Section ${limit('section')}`), 'label limits');
  });

  console.log(`✓ install-skill: ${passed} passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
