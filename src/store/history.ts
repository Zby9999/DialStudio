// Undo and redo of current values (Ticket #16). One history per store, so per page in the stage: every Subject
// on that page shares it, in the order the changes happened. It records values and the active preset for Seed switches, never structure (Sections,
// labels, moves), and lives only as long as the page: it is not kept anywhere.
//
// What makes one step:
// - Everything that changes while a control is in hand (pointer down on it until pointer up): a whole drag, both
//   values of a locked pair, a click on a reset button.
// - What one command wrote to Subject files: one `set` or `batch` shares a command ID and a fallback mtime.
//   Watcher delivery can be much later. An intervening step on top still separates the changes.
import type { SeedState } from '../seed-rules';
import type { DialValue, SubjectFile } from './DialStore';
import { VALUE_HISTORY_LIMIT } from '../writer/protocol';

export type PresetSelection = { before: string | null; after: string | null };
export type DeferredValues = { values: Record<string, DialValue>; state?: SeedState };
export type HistoryChange = {
  panelId: string;
  path: string;
  before: DialValue;
  after: DialValue;
  preset?: PresetSelection;
  /** Before first mount the command can change which provisional values
   * are explicit, even when no number changes. Resolve both sides later. */
  generation?: { before: DeferredValues; after: DeferredValues };
};
/** A value to put back: `before` of each change on undo, `after` on redo. */
export type HistoryApply = { panelId: string; path: string; value: DialValue; preset?: string | null; generation?: SeedState };

type Step = Map<string, HistoryChange> & { gesture?: string };

// The CLI timestamps the staged files with one Date (whole milliseconds). Some file systems truncate
// the seconds passed to utimes to microseconds. Only unstamped writes, such as a git checkout,
// still need the 50 ms grouping window. A second CLI process can start well inside that window.
type Revision = string | number;
function sameWrite(first: Revision, next: Revision): boolean {
  if (first === next) return true;
  if (typeof first !== 'number' || typeof next !== 'number') return false;
  const stamped = (ms: number) => Math.abs(ms - Math.round(ms)) <= 0.001;
  return !stamped(first) && !stamped(next) && Math.abs(first - next) <= 50;
}

const keyOf = (change: { panelId: string; path: string }) => `${change.panelId}\0${change.path}`;

export class ValueHistory {
  /** `same` is the store's own value equality (`sameDialValue`). */
  constructor(private readonly same: (a: unknown, b: unknown) => boolean) {}

  private done: Step[] = [];
  private undone: Step[] = [];
  /** The step changes merge into: a gesture's while a control is held, or a text field's while typing goes on. */
  private open: { step: Step; key: string } | null = null;
  private holding = false;
  /** One revision for each CLI command, or a file timestamp when no command ID is available. */
  private fromFiles: { step: Step; revision: Revision } | null = null;

  /** A control is in hand: what changes until `release` is one step. */
  hold(): void {
    this.holding = true;
    this.open = null;
  }

  release(): void {
    this.holding = false;
    if (this.open?.key === 'gesture') this.open = null;
  }

  /**
   * Record changes made in one go. A file's revision groups the changes from the same command.
   * `typing` names the text field the change came from, so further typing there joins the same step.
   */
  record(changes: HistoryChange[], options: { from: 'page' | 'file'; typing?: string; revision?: Revision | null }): void {
    if (!changes.length) return;
    let key: string | null = null;
    if (options.from === 'page') key = this.holding ? 'gesture' : options.typing ? `typing\0${options.typing}` : null;
    let step: Step;
    // A gesture's step stays open under a file's step that lands mid-drag (their controls differ: the held one keeps
    // the user's value), so the drag is still one step. Typing joins only a step still on top.
    const top = this.done[this.done.length - 1];
    const revision = options.from === 'file' ? options.revision ?? null : null;
    // A peer can flush a held drag both before and after a CLI edit.
    // Find that gesture in the bounded history, leaving the command above it.
    const gesture = typeof revision === 'string' && revision.startsWith('drag:') ? revision : undefined;
    const continuing = gesture && this.done.find(candidate => candidate.gesture === gesture);
    if (continuing) {
      step = continuing;
    } else if (revision !== null && this.fromFiles && this.fromFiles.step === top && sameWrite(this.fromFiles.revision, revision)) {
      step = this.fromFiles.step;
    } else if (key && this.open?.key === key && (key === 'gesture' ? this.done.includes(this.open.step) : top === this.open.step)) {
      step = this.open.step;
    } else {
      step = new Map();
      if (gesture) step.gesture = gesture;
      this.done.push(step);
      if (this.done.length > VALUE_HISTORY_LIMIT) this.done.shift();
      if (key) this.open = { step, key };
      else if (this.open?.key !== 'gesture') this.open = null;
    }
    if (revision !== null && this.fromFiles?.step !== step) this.fromFiles = { step, revision };
    this.undone = [];
    for (const change of changes) {
      const earlier = step.get(keyOf(change));
      step.set(keyOf(change), earlier ? { ...earlier, after: change.after } : change);
    }
    // A drag that came back where it began, or typing taken back in the field, changed nothing: no step for it.
    if ([...step.values()].every((change) => this.same(change.before, change.after) && !change.generation)) {
      this.done.splice(this.done.lastIndexOf(step), 1);
      if (this.open?.step === step) this.open = null;
      if (this.fromFiles?.step === step) this.fromFiles = null;
    }
  }

  /** Walk from the current values in each direction. A Seed switch can
   * acquire a delta even for a key that used to generate the same value
   * on both sides. Keep the original steps and any sibling Subjects. */
  rebase(
    panelId: string, current: SubjectFile, project: (input: SubjectFile) => SubjectFile,
    changes: (id: string, before: SubjectFile, after: SubjectFile) => HistoryChange[],
  ) {
    const projected = project(current);
    for (const stack of [this.done, this.undone]) {
      const undo = stack === this.done;
      const input = { values: { ...current.values }, seedState: current.seedState };
      let from = projected;
      for (let i = stack.length - 1; i >= 0; i--) {
        const step = stack[i];
        const edits = [...step.values()].filter(c => c.panelId === panelId);
        if (!edits.length) continue;
        for (const change of edits) {
          input.values[change.path] = undo ? change.before : change.after;
          if (change.generation) input.seedState = change.generation[undo ? 'before' : 'after'].state;
          step.delete(keyOf(change));
        }
        const to = project(input);
        const updated = undo ? changes(panelId, to, from) : changes(panelId, from, to);
        const preset = edits.find(c => c.preset);
        if (preset?.preset && updated.length) {
          (updated.find(c => c.path === preset.path) ?? updated[0]).preset = preset.preset;
        }
        for (const change of updated) step.set(keyOf(change), change);
        if (!step.size) stack.splice(i, 1);
        from = to;
      }
    }
    return projected;
  }

  /** Resolve pending selections in place, including commands that only
   * changed explicit keys. Keep unrelated edits in their original steps. */
  complete(panelId: string, resolve: (input: DeferredValues) => DeferredValues) {
    for (const stack of [this.done, this.undone]) {
      for (const step of [...stack]) {
        const entry = [...step.values()].find(c => c.panelId === panelId && c.generation);
        if (!entry?.generation) continue;
        const before = resolve(entry.generation.before);
        const after = resolve(entry.generation.after);
        if (before.state?.pending || after.state?.pending) continue;
        for (const [key, change] of step) if (change.panelId === panelId) step.delete(key);
        for (const [path, value] of Object.entries(after.values)) {
          if (this.same(before.values[path], value)) continue;
          const change: HistoryChange = { panelId, path, before: before.values[path], after: value };
          if (path === after.state?.key) change.generation = { before, after };
          step.set(keyOf(change), change);
        }
        if (!step.size) stack.splice(stack.indexOf(step), 1);
      }
    }
  }

  /** The values to put back to undo the last step, or null when there is none. */
  undo(): HistoryApply[] | null {
    this.open = null;
    this.fromFiles = null;
    const step = this.done.pop();
    if (!step) return null;
    this.undone.push(step);
    return [...step.values()].map(({ panelId, path, before, preset, generation }) => ({ panelId, path, value: before, preset: preset?.before, generation: generation?.before.state }));
  }

  /** The values to put back to redo the last undone step, or null when there is none. */
  redo(): HistoryApply[] | null {
    this.open = null;
    this.fromFiles = null;
    const step = this.undone.pop();
    if (!step) return null;
    this.done.push(step);
    return [...step.values()].map(({ panelId, path, after, preset, generation }) => ({ panelId, path, value: after, preset: preset?.after, generation: generation?.after.state }));
  }
}
