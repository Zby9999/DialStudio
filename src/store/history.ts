// Undo and redo of current values (Ticket #16). One history per store, so per page in the stage: every Subject
// on that page shares it, in the order the changes happened. It records values only, never structure (Sections,
// labels, moves), and lives only as long as the page: it is not kept anywhere.
//
// What makes one step:
// - Everything that changes while a control is in hand (pointer down on it until pointer up): a whole drag, both
//   values of a locked pair, a click on a reset button.
// - What one command wrote to Subject files: one `dialstudio set`, however many Subjects it changes (or one git
//   checkout). The files it writes share their write time (mtime) to within ONE_WRITE_MS, so changes whose files
//   were written that close together, with no other step on top in between, are one step, however late the watcher
//   reports them. A command run after it, even straight after (`&&`), wrote later and is a step of its own.
import type { DialValue } from './DialStore';

export type HistoryChange = { panelId: string; path: string; before: DialValue; after: DialValue };
/** A value to put back: `before` of each change on undo, `after` on redo. */
export type HistoryApply = { panelId: string; path: string; value: DialValue };

type Step = Map<string, HistoryChange>;

/** Oldest steps fall off past this many. */
const LIMIT = 200;
/** Files written this close together are one command's: it writes them back to back, and the next command takes
 * far longer than this to start (about 100ms for node alone). */
const ONE_WRITE_MS = 50;

const keyOf = (change: { panelId: string; path: string }) => `${change.panelId}\0${change.path}`;

export class ValueHistory {
  /** `same` is the store's own value equality (`sameDialValue`). */
  constructor(private readonly same: (a: unknown, b: unknown) => boolean) {}

  private done: Step[] = [];
  private undone: Step[] = [];
  /** The step changes merge into: a gesture's while a control is held, or a text field's while typing goes on. */
  private open: { step: Step; key: string } | null = null;
  private holding = false;
  /** The last step from Subject files and when its first file was written: files written with it join it. */
  private fromFiles: { step: Step; writtenAt: number } | null = null;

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
   * Record changes made in one go. `from: 'file'` is a change from a Subject's file, written at `writtenAt` (its
   * mtime; null when unknown): its own step, or the step of the files the same command wrote.
   * `typing` names the text field the change came from, so further typing there joins the same step.
   */
  record(changes: HistoryChange[], options: { from: 'page' | 'file'; typing?: string; writtenAt?: number | null }): void {
    if (!changes.length) return;
    let key: string | null = null;
    if (options.from === 'page') key = this.holding ? 'gesture' : options.typing ? `typing\0${options.typing}` : null;
    let step: Step;
    // A gesture's step stays open under a file's step that lands mid-drag (their controls differ: the held one keeps
    // the user's value), so the drag is still one step. Typing joins only a step still on top.
    const top = this.done[this.done.length - 1];
    const writtenAt = options.from === 'file' ? options.writtenAt ?? null : null;
    // Only while the command's step is on top: a step pushed since (a click, a key) parts them. A drag going on
    // underneath (its step stays open below) does not.
    if (writtenAt !== null && this.fromFiles && this.fromFiles.step === top && Math.abs(writtenAt - this.fromFiles.writtenAt) <= ONE_WRITE_MS) {
      step = this.fromFiles.step;
    } else if (key && this.open?.key === key && (key === 'gesture' ? this.done.includes(this.open.step) : top === this.open.step)) {
      step = this.open.step;
    } else {
      step = new Map();
      this.done.push(step);
      if (this.done.length > LIMIT) this.done.shift();
      if (key) this.open = { step, key };
      else if (this.open?.key !== 'gesture') this.open = null;
    }
    if (writtenAt !== null && this.fromFiles?.step !== step) this.fromFiles = { step, writtenAt };
    for (const change of changes) {
      const earlier = step.get(keyOf(change));
      step.set(keyOf(change), earlier ? { ...earlier, after: change.after } : change);
    }
    this.undone = [];
    // A drag that came back where it began, or typing taken back in the field, changed nothing: no step for it.
    if ([...step.values()].every((change) => this.same(change.before, change.after))) {
      this.done.splice(this.done.lastIndexOf(step), 1);
      if (this.open?.step === step) this.open = null;
      if (this.fromFiles?.step === step) this.fromFiles = null;
    }
  }

  /** The values to put back to undo the last step, or null when there is none. */
  undo(): HistoryApply[] | null {
    this.open = null;
    this.fromFiles = null;
    const step = this.done.pop();
    if (!step) return null;
    this.undone.push(step);
    return [...step.values()].map(({ panelId, path, before }) => ({ panelId, path, value: before }));
  }

  /** The values to put back to redo the last undone step, or null when there is none. */
  redo(): HistoryApply[] | null {
    this.open = null;
    this.fromFiles = null;
    const step = this.undone.pop();
    if (!step) return null;
    this.done.push(step);
    return [...step.values()].map(({ panelId, path, after }) => ({ panelId, path, value: after }));
  }
}
