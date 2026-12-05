// `dialstudio discard <subject>|<subject.control>...` (issue #74): delete retired values for good. A retired value is
// a tuned value whose control left the code; the page keeps it under `retired` in the Subject's file and puts it back
// when the code declares the control again. Nothing else deletes one: the command line never does it by itself, and
// an agent asks the person first. Only `retired` in the file changes.
import { CommandError, checkUnchanged, findSubject, nearest, writeFiles, type Control, type Json, type Subject } from './subjects';

export const DISCARD_USAGE = `  dialstudio discard <subject>|<subject.control>... delete retired values (tuned values of controls no longer in the
                                                    code) of a Subject, or one by key; they cannot come back after`;

export function discard(subjects: Subject[], args: string[], json: boolean, show: (control: Control) => string): string {
  if (!args.length) throw new CommandError('usage: dialstudio discard <subject>|<subject.control>...', 2);
  // Check everything before writing anything.
  const chosen = new Map<Subject, Set<string>>();
  const empty: Subject[] = [];
  for (const arg of args) {
    if (arg.startsWith('--')) throw new CommandError(`unknown option ${arg}; usage: dialstudio discard <subject>|<subject.control>...`, 2);
    const dot = arg.indexOf('.');
    const subject = findSubject(subjects, dot < 0 ? arg : arg.slice(0, dot));
    const keys = chosen.get(subject) ?? new Set<string>();
    if (dot < 0) {
      if (!subject.retired.length && !empty.includes(subject)) empty.push(subject);
      for (const control of subject.retired) keys.add(control.key);
    } else {
      const key = arg.slice(dot + 1);
      if (!subject.retired.some((control) => control.key === key)) throw new CommandError(notRetired(subject, arg, key));
      keys.add(key);
    }
    if (keys.size) chosen.set(subject, keys);
  }
  const writes: { file: string; text: string }[] = [];
  const discarded: Control[] = [];
  for (const [subject, keys] of chosen) {
    checkUnchanged(subject, `discarding retired values of ${subject.key}`);
    const { retired, ...rest } = subject.file;
    const left = Object.fromEntries(Object.entries(retired as Record<string, Json>).filter(([key]) => !keys.has(key)));
    const file = Object.keys(left).length ? { ...rest, retired: left } : rest;
    writes.push({ file: subject.filePath, text: JSON.stringify(file, null, 2) + '\n' });
    discarded.push(...subject.retired.filter((control) => keys.has(control.key)));
  }
  writeFiles(writes);
  if (json) return JSON.stringify(discarded.map((control) => ({ path: control.path, value: control.value }))) + '\n';
  return discarded.map((control) => `${control.path} discarded (was ${show(control)})\n`).join('')
    + empty.map((subject) => `${subject.key} has no retired values\n`).join('');
}

function notRetired(subject: Subject, name: string, key: string): string {
  const keys = subject.retired.map((control) => control.key);
  if (!keys.length) return `${name} is not retired; ${subject.key} has no retired values`;
  const near = nearest(key, keys);
  return near ? `${name} is not retired; did you mean ${subject.key}.${near}?` : `${name} is not retired; retired in ${subject.key}: ${keys.join(', ')}`;
}
