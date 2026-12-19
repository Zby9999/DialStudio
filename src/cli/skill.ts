// `mallestudio install-skill` (issue #25): install the companion Skill for agents on this computer.
//
// The Skill's source is `skills/mallestudio/` in this repository, shipped in the package beside `dist/`. The command
// copies that folder to Claude Code's user-level skills folder (`~/.claude/skills/mallestudio`, or under
// CLAUDE_CONFIG_DIR), replacing an earlier copy, so a new session finds it. Agents that read one global instructions
// file instead (Codex: `~/.codex/AGENTS.md` or CODEX_HOME; pi: `~/.pi/agent/AGENTS.md`) get a short entry note in it,
// between markers, pointing at the installed SKILL.md; the rest of their file is kept, and running the command again
// rewrites the note in place. An agent whose folder does not exist is skipped: the command never sets one up.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CommandError } from './subjects';

export const SKILL_USAGE = `  mallestudio install-skill                          install the agent Skill for Claude Code (~/.claude/skills/mallestudio)
                                                    and write an entry note for Codex and pi when they are set up`;

const SKILL_NAME = 'mallestudio';
const BEGIN = '<!-- mallestudio:begin -->';
const END = '<!-- mallestudio:end -->';

/** The Skill's source folder: `skills/mallestudio` at the package root, two levels above `dist/writer/cli.js`. */
function skillSource(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const source = path.resolve(here, '../../skills', SKILL_NAME);
  if (!fs.existsSync(path.join(source, 'SKILL.md'))) throw new CommandError(`the Skill's files are missing from the package (${source})`);
  return source;
}

/** The `name:` in a SKILL.md's frontmatter, or null. */
function skillName(file: string): string | null {
  const match = /^---\r?\n[\s\S]*?^name:\s*(.+?)\s*$/m.exec(fs.readFileSync(file, 'utf8'));
  return match ? match[1] : null;
}

/** `text` with the Dialstudio note in place of the one between the markers, or appended after a blank line. */
function withNote(text: string, note: string): string {
  const block = `${BEGIN}\n${note}\n${END}\n`;
  const start = text.indexOf(BEGIN);
  const end = text.indexOf(END, start);
  if (start !== -1 && end !== -1) {
    let after = end + END.length;
    if (text[after] === '\n') after++;
    return text.slice(0, start) + block + text.slice(after);
  }
  if (!text) return block;
  return text + (text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n') + block;
}

/** An agent's own folder: the one its environment variable names, else the default under the home folder. */
function agentDir(variable: string, ...fallback: string[]): string {
  const named = process.env[variable];
  return named ? path.resolve(named) : path.join(os.homedir(), ...fallback);
}

export function installSkill(args: string[]): string {
  if (args.length) throw new CommandError(`install-skill takes no arguments: mallestudio install-skill`, 2);
  const source = skillSource();
  const target = path.join(agentDir('CLAUDE_CONFIG_DIR', '.claude'), 'skills', SKILL_NAME);
  const targetSkill = path.join(target, 'SKILL.md');

  // Check before writing anything: the folder is replaced whole, so it must be ours (or absent).
  if (fs.existsSync(target)) {
    const name = fs.existsSync(targetSkill) ? skillName(targetSkill) : null;
    if (name !== SKILL_NAME) throw new CommandError(`${target} holds another skill (${name ?? 'no SKILL.md'}); move it away first`);
  }

  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true });
  const lines = [`installed the Dialstudio skill for Claude Code in ${target}`];

  const note = `## Dialstudio\n\nWhen a project uses Dialstudio (a \`dialstudio/\` folder, \`useDialKit\`, \`createDialKit\`, the \`mallestudio\` command) and the user asks to add, change, organize or save tuning controls, read ${targetSkill} first and follow it.`;
  const agents = [
    { name: 'Codex', dir: agentDir('CODEX_HOME', '.codex') },
    { name: 'pi', dir: agentDir('PI_CODING_AGENT_DIR', '.pi', 'agent') },
  ];
  for (const agent of agents) {
    if (!fs.existsSync(agent.dir)) {
      lines.push(`skipped ${agent.name}: no ${agent.dir}`);
      continue;
    }
    const file = path.join(agent.dir, 'AGENTS.md');
    const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    fs.writeFileSync(file, withNote(before, note));
    lines.push(`wrote the entry note for ${agent.name} in ${file}`);
  }
  return lines.join('\n') + '\n';
}
