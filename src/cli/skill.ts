import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CommandError } from './subjects';

export const SKILL_USAGE = `  mallestudio install-skill                          install the shared and Claude Code Skills, plus Codex and pi integration when present
  mallestudio install-skill --project [<dir>]        sync the project Skill and AGENTS.md (default: current directory)`;

const SKILL_NAME = 'mallestudio';
const BEGIN = '<!-- mallestudio:begin -->';
const END = '<!-- mallestudio:end -->';
const PROJECT_SKILL = '.agents/skills/mallestudio';

export function agentDir(variable: string, ...fallback: string[]): string {
  const named = process.env[variable];
  return named ? path.resolve(named) : path.join(os.homedir(), ...fallback);
}

// Validate all destinations before changing any of them. Never follow a project's
// links into another checkout or a user's global agent configuration.
function directory(dir: string): boolean {
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) throw new CommandError(`expected a directory without symlinks at ${dir}`);
  return Boolean(stat);
}

function read(file: string): string | undefined {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile() || stat.nlink > 1) throw new CommandError(`expected an unlinked regular file at ${file}`);
  return fs.readFileSync(file, 'utf8');
}

export function planNote(dir: string, skill: string) {
  const file = path.join(dir, 'AGENTS.md');
  const before = read(file) ?? '';
  const newline = before.includes('\r\n') ? '\r\n' : '\n';
  const block = [
    BEGIN,
    `For MalleStudio (Dialstudio) setup, tuning, Studio or Variants, read \`${skill}\` first.`,
    'Open the printed /__dialstudio Workbench URL. The host owns the sidebar and Stage.',
    END,
  ].join(newline);
  const start = before.indexOf(BEGIN);
  const end = before.indexOf(END);
  if ((start < 0) !== (end < 0) || end < start || start !== before.lastIndexOf(BEGIN) || end !== before.lastIndexOf(END)) {
    throw new CommandError(`repair the mallestudio markers in ${file} first`);
  }
  const separator = !before || before.endsWith(newline + newline) ? '' : before.endsWith(newline) ? newline : newline + newline;
  const after = start < 0 ? before + separator + block + newline : before.slice(0, start) + block + before.slice(end + END.length);
  return { file, before, after, changed: before !== after, write() { if (before !== after) fs.writeFileSync(file, after); } };
}

export function planCopy(base: string, { replaceLegacyFiles = false } = {}) {
  const source = fileURLToPath(new URL('../../skills/mallestudio/', import.meta.url));
  const files = fs.readdirSync(source);
  if (!files.includes('SKILL.md')) throw new CommandError(`the Skill's files are missing from the package (${source})`);
  directory(base);
  directory(path.join(base, 'skills'));
  const target = path.join(base, 'skills', SKILL_NAME);
  const exists = directory(target);
  const entries = exists ? fs.readdirSync(target, { withFileTypes: true }) : [];
  for (const entry of entries) {
    const expected = files.find(file => file.toLowerCase() === entry.name.toLowerCase());
    if (expected && expected !== entry.name) throw new CommandError(`rename ${path.join(target, entry.name)} to ${expected} first`);
  }
  if (exists) {
    const text = read(path.join(target, 'SKILL.md')) ?? '';
    const header = /^---\r?\n([\s\S]*?)\n---(?:\r?\n|$)/.exec(text)?.[1];
    const name = header?.match(/^name:[ \t]*(.*)$/m)?.[1].trim();
    if (name !== SKILL_NAME) throw new CommandError(`${target} holds another skill (${name || 'no SKILL.md'}); move it away first`);
  }
  const updates = files.map(name => ({
    file: path.join(target, name), text: fs.readFileSync(path.join(source, name), 'utf8'),
  })).filter(({ file, text }) => read(file) !== text);
  // Only the original global Claude installer owns loose Markdown references.
  // Never remove directories, links or additions to the new destinations.
  const stale = entries.filter(entry => replaceLegacyFiles && entry.isFile() && entry.name.endsWith('.md') && !files.includes(entry.name));
  const changed = updates.length + stale.length > 0;
  return { target, updates, changed, write() {
    if (!changed) return;
    fs.mkdirSync(target, { recursive: true });
    for (const { file, text } of updates) fs.writeFileSync(file, text);
    for (const entry of stale) fs.unlinkSync(path.join(target, entry.name));
  } };
}

export function installProjectSkill(dir: string) {
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new CommandError(`no folder ${dir}`);
  const shared = planCopy(path.join(dir, '.agents'));
  // Claude Code lists project Skills under .claude only, even with AGENTS.md present.
  const claude = planCopy(path.join(dir, '.claude'));
  const note = planNote(dir, `${PROJECT_SKILL}/SKILL.md`);
  shared.write();
  claude.write();
  note.write();
  const done = shared.changed || claude.changed || note.changed;
  return { done, text: `project Skill ${PROJECT_SKILL}/, .claude/skills/mallestudio/ and AGENTS.md ${done ? 'installed' : 'up to date'}` };
}

export function installSkill(args: string[]): string {
  if (args[0] === '--project' && args.length <= 2 && !args[1]?.startsWith('-')) {
    const dir = path.resolve(args[1] ?? '.');
    return `${installProjectSkill(dir).text} in ${dir}\n`;
  }
  if (args.length) throw new CommandError(`usage:\n${SKILL_USAGE}`, 2);
  const shared = planCopy(path.join(os.homedir(), '.agents'));
  const claude = planCopy(agentDir('CLAUDE_CONFIG_DIR', '.claude'), { replaceLegacyFiles: true });
  const codex = agentDir('CODEX_HOME', '.codex');
  const pi = agentDir('PI_CODING_AGENT_DIR', '.pi', 'agent');
  const copies = [shared, claude];
  if (directory(codex)) copies.push(planCopy(codex));
  const agents = [
    { name: 'Codex', dir: codex, target: path.join(codex, 'skills', SKILL_NAME) },
    { name: 'pi', dir: pi, target: shared.target },
  ].map(agent => ({ ...agent, note: directory(agent.dir) ? planNote(agent.dir, path.join(agent.target, 'SKILL.md')) : null }));
  const lines = [];
  for (const copy of copies) {
    copy.write();
    lines.push(`${copy.changed ? 'installed' : 'up to date'}: ${copy.target}`);
  }
  for (const { name, dir, note } of agents) {
    if (!note) lines.push(`skipped ${name}: no ${dir}`);
    else {
      note.write();
      lines.push(`${note.changed ? 'wrote' : 'kept'} the entry note for ${name} in ${note.file}`);
    }
  }
  return lines.join('\n') + '\n';
}
