// The play bar's clock (Ticket #24; GLOSSARY: Play bar). One per page, a page singleton like DialStore, so the
// workbench's host page reaches it in the stage (`stage.contentWindow[Symbol.for(PLAYBAR_STORE_KEY)]`) and drives
// it with plain function calls (docs/adr/0004). It runs in the page's realm: the page's requestAnimationFrame
// advances the time, so a page that draws from the time draws it in the same frame.
//
// A page takes part in one of two ways, told apart by what it gives:
// - a clock: a duration. The page renders at the time the bar gives it; the bar plays, pauses, scrubs and
//   steps frames. An optional replay callback runs when the bar starts over.
// - replay only: a replay callback and no duration. The page can't render at a given time, only start its
//   animation over. No bar is shown (no progress would be true): replay is a button in the title bar (replay.ts),
//   and a finished change in a Transition control replays once (#58).
import { callListeners, pageSingleton, warnOnce } from '../store/shared';

export type PlaybarEntry =
  | { mode: 'clock'; duration: number; onReplay?: () => void }
  | { mode: 'replay'; onReplay: () => void };

export type PlaybarState = {
  /** null: no page part takes part; the bar is not shown. */
  mode: 'clock' | 'replay' | null;
  /** Seconds; 0 when not a clock. */
  duration: number;
  /** Seconds, 0..duration. */
  time: number;
  playing: boolean;
};

/** The step of the arrow keys: one frame at 60 frames a second. */
export const FRAME = 1 / 60;
/** Dispatched on the page's window when its play bar store is made, for a host page that looked before it existed. */
export const PLAYBAR_READY_EVENT = 'dialstudio:playbar';

const IDLE: PlaybarState = { mode: null, duration: 0, time: 0, playing: false };

class PlaybarStoreClass {
  /** Who takes part, in registration order; the last is shown. A slot keeps its place when its entry is updated. */
  private slots: { entry: PlaybarEntry }[] = [];
  private slotOf = new WeakMap<PlaybarEntry, { entry: PlaybarEntry }>();
  private state: PlaybarState = IDLE;
  private listeners = new Set<() => void>();
  private frame: number | null = null;
  private last = 0;

  /** Take part with `entry` until the returned function runs. A clock starts playing from 0. The latest entry is the one shown. */
  register(entry: PlaybarEntry): () => void {
    if (entry.mode === 'clock' && !validDuration(entry.duration)) {
      warnOnce(`the play bar needs a duration in seconds above 0, got ${entry.duration}`);
    }
    if (this.slots.length) warnOnce('more than one play bar on the page: the last one declared is shown');
    const slot = { entry };
    this.slots.push(slot);
    this.slotOf.set(entry, slot);
    this.show(entry, true);
    return () => {
      const at = this.slots.indexOf(slot);
      if (at < 0) return;
      const wasShown = at === this.slots.length - 1;
      this.slots.splice(at, 1);
      if (!wasShown) return;
      const next = this.slots[this.slots.length - 1];
      if (next) this.show(next.entry, false);
      else {
        this.stopFrames();
        this.set(IDLE);
      }
    };
  }

  /** Change what `registered` (the entry first given to `register`) says, such as a new duration, without starting over: the time and whether it plays are kept. */
  update(registered: PlaybarEntry, next: PlaybarEntry): void {
    const slot = this.slotOf.get(registered);
    const at = slot ? this.slots.indexOf(slot) : -1;
    if (!slot || at < 0) return;
    slot.entry = next;
    if (at === this.slots.length - 1) this.show(next, false);
  }

  getState = (): PlaybarState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  play(): void {
    if (this.state.mode !== 'clock' || this.state.playing) return;
    // At the end, play starts over.
    const time = this.state.time >= this.state.duration ? 0 : this.state.time;
    this.set({ ...this.state, time, playing: true });
    this.startFrames();
  }

  pause(): void {
    if (!this.state.playing) return;
    this.stopFrames();
    this.set({ ...this.state, playing: false });
  }

  toggle(): void {
    if (this.state.playing) this.pause();
    else this.play();
  }

  /** Jump to `time` seconds, paused. The page gets it in its next render, with nothing in between. */
  seek(time: number): void {
    if (this.state.mode !== 'clock') return;
    this.stopFrames();
    this.set({ ...this.state, time: clamp(time, 0, this.state.duration), playing: false });
  }

  /** Step `frames` frames (negative: back), paused, landing on a frame. */
  step(frames: number): void {
    if (this.state.mode !== 'clock') return;
    const frame = Math.round(this.state.time / FRAME) + frames;
    this.seek(Math.min(frame * FRAME, this.state.duration));
  }

  /** Start over: a clock goes to 0 and plays; the page's replay callback runs either way. */
  replay(): void {
    const entry = this.slots[this.slots.length - 1]?.entry;
    if (!entry) return;
    if (this.state.mode === 'clock') {
      this.stopFrames();
      this.set({ ...this.state, time: 0, playing: true });
      this.startFrames();
    }
    entry.onReplay?.();
  }

  /** A change in a Transition control has settled (#58): a page with replay only starts over once, to show it. A clock is left alone. */
  replayAfterTransition(): void {
    if (this.state.mode === 'replay') this.replay();
  }

  private show(entry: PlaybarEntry, fresh: boolean): void {
    if (entry.mode === 'replay') {
      this.stopFrames();
      this.set({ mode: 'replay', duration: 0, time: 0, playing: false });
      return;
    }
    const duration = validDuration(entry.duration) ? entry.duration : 0;
    if (fresh || this.state.mode !== 'clock') {
      this.set({ mode: 'clock', duration, time: 0, playing: duration > 0 });
      if (duration > 0) this.startFrames();
      else this.stopFrames();
    } else {
      this.set({ ...this.state, duration, time: Math.min(this.state.time, duration) });
    }
  }

  private set(state: PlaybarState): void {
    this.state = state;
    callListeners(this.listeners);
  }

  private startFrames(): void {
    if (this.frame !== null || typeof requestAnimationFrame !== 'function') return;
    this.last = performance.now();
    const tick = (now: number) => {
      this.frame = null;
      if (!this.state.playing) return;
      const time = Math.min(this.state.time + Math.max(0, now - this.last) / 1000, this.state.duration);
      this.last = now;
      const ended = time >= this.state.duration;
      this.set({ ...this.state, time, playing: !ended });
      if (!ended) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private stopFrames(): void {
    if (this.frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frame);
    this.frame = null;
  }
}

function validDuration(duration: number): boolean {
  return Number.isFinite(duration) && duration > 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

export type PlaybarStoreType = PlaybarStoreClass;

let created = false;
export const PlaybarStore: PlaybarStoreClass = pageSingleton('PlaybarStore', () => {
  created = true;
  return new PlaybarStoreClass();
});
if (created && typeof window !== 'undefined' && typeof Event === 'function') window.dispatchEvent(new Event(PLAYBAR_READY_EVENT));
