// The initials bar's rules (Ticket #12): which Subjects it lists, what each button shows, which one the
// sidebar shows, and where that choice is kept. No DOM beyond the host page's storage.

export interface SidebarSubject {
  /** The Subject's key. */
  id: string;
  /** Its label, shown in full on hover. */
  label: string;
}

/** Where the host page keeps the chosen Subject's key (its own origin's localStorage). Interface state, not a
 * current value: docs/adr/0002 keeps current values in the Subject files only. */
export const SUBJECT_STORAGE_KEY = 'dialstudio.workbench.subject';

function characters(text: string): string[] {
  // By code point, so a character outside the BMP is never split.
  return Array.from(text.trim());
}

/** What each Subject's button shows: the label's first character, or its first two when another Subject's
 * label starts with the same character. An empty label falls back to the key. */
export function subjectInitials(subjects: readonly SidebarSubject[]): Map<string, string> {
  const chars = new Map<string, string[]>();
  for (const subject of subjects) {
    const label = characters(subject.label);
    chars.set(subject.id, label.length ? label : characters(subject.id));
  }
  const sharing = new Map<string, number>();
  for (const [first = ''] of chars.values()) sharing.set(first, (sharing.get(first) ?? 0) + 1);
  const initials = new Map<string, string>();
  for (const [id, label] of chars) {
    const [first = ''] = label;
    initials.set(id, label.slice(0, (sharing.get(first) ?? 0) > 1 ? 2 : 1).join(''));
  }
  return initials;
}

/** The Subject the sidebar shows: the one last chosen while it is on the page, else the first. Undefined for none. */
export function shownSubject(subjects: readonly SidebarSubject[], chosen: string | null): string | undefined {
  return subjects.find((s) => s.id === chosen)?.id ?? subjects[0]?.id;
}

export function readChosenSubject(storage: Storage | undefined): string | null {
  try {
    return storage?.getItem(SUBJECT_STORAGE_KEY) ?? null;
  } catch {
    // Storage blocked: start from the first Subject.
    return null;
  }
}

export function keepChosenSubject(storage: Storage | undefined, id: string): void {
  try {
    storage?.setItem(SUBJECT_STORAGE_KEY, id);
  } catch {
    // Not kept across reloads; switching still works.
  }
}
