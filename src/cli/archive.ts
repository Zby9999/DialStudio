// Archiving a Subject (Ticket #13): `dialstudio archive|restore <subject>...`. Archived is structure (docs/adr/0003):
// `"archived": true` under `structure` in the Subject's file. Its values still apply on the page and `set` still
// changes them; only the workbench's sidebar leaves the Subject out until it is restored. Nothing else in the file
// changes, so a restored Subject comes back where it was, with the values it has.
import { withArchived } from '../store/structure';
import { CommandError, checkUnchanged, findSubject, isRecord, writeFiles, type Json, type Subject } from './subjects';

export const ARCHIVE_COMMANDS = ['archive', 'restore'] as const;
export type ArchiveCommand = (typeof ARCHIVE_COMMANDS)[number];

export const ARCHIVE_USAGE = `  dialstudio archive <subject>...                   take Subjects out of the sidebar; their values still apply
  dialstudio restore <subject>...                   put archived Subjects back in the sidebar, where they were`;

export function archive(command: ArchiveCommand, subjects: Subject[], args: string[], json: boolean): string {
  if (!args.length) throw new CommandError(`usage: dialstudio ${command} <subject>...`, 2);
  for (const arg of args) {
    if (arg.startsWith('--')) throw new CommandError(`unknown option ${arg}; usage: dialstudio ${command} <subject>...`, 2);
    if (arg.includes('.')) throw new CommandError(`${command} takes Subjects, not controls: dialstudio ${command} ${arg.split('.')[0]}`, 2);
  }
  // Check everything before writing anything.
  const targets = [...new Set(args)].map((key) => findSubject(subjects, key));
  const archived = command === 'archive';
  const writes: { subject: Subject; file: Record<string, Json> }[] = [];
  for (const subject of targets) {
    if (subject.archived === archived) continue;
    const structure = subject.file.structure;
    if (structure !== undefined && !isRecord(structure)) throw new CommandError(`"structure" in dialstudio/works/default/${subject.key}.json is not an object; fix it first`);
    const { structure: _structure, ...file } = subject.file;
    const next = withArchived(structure, archived);
    checkUnchanged(subject, `${command === 'archive' ? 'archiving' : 'restoring'} ${subject.key}`);
    writes.push({ subject, file: next === undefined ? file : { ...file, structure: next } });
  }
  writeFiles(writes.map(({ subject, file }) => ({ file: subject.filePath, text: JSON.stringify(file, null, 2) + '\n' })));
  const changed = new Set(writes.map(({ subject }) => subject));
  if (json) return JSON.stringify(targets.map((subject) => ({ subject: subject.key, archived, changed: changed.has(subject) }))) + '\n';
  return targets.map((subject) => {
    const name = subject.label === null ? subject.key : `${subject.key} ${JSON.stringify(subject.label)}`;
    if (changed.has(subject)) return `${name} ${archived ? 'archived' : 'restored'}\n`;
    return `${name} ${archived ? 'is already archived' : 'is not archived'}\n`;
  }).join('');
}
