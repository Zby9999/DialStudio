// The play bar from plain JavaScript (Ticket #24). Two functions, one per way of taking part:
//
//   const bar = createPlaybar({ duration: 2, onTime: (time) => draw(time) });  // a clock: draw at `time` (seconds)
//   createPlaybarReplay(() => restart());                                       // replay only: in the title bar
import { attachPlaybar } from '../playbar/page';
import { PlaybarStore, type PlaybarEntry } from '../playbar/store';

export interface CreatePlaybarOptions {
  /** How long the animation is, in seconds. */
  duration: number;
  /** Draw the page at `time` (seconds). Called at once, then whenever the time changes: each frame while playing, each move while scrubbing. */
  onTime: (time: number) => void;
  /** Runs when the bar starts over (replay), after the time is back at 0. */
  onReplay?: () => void;
}

export interface PlaybarController {
  /** The time now, in seconds. */
  readonly time: number;
  /** Leave the play bar. */
  destroy(): void;
}

/** A clock: the play bar gives the time and `onTime` draws the page at it. */
export function createPlaybar(options: CreatePlaybarOptions): PlaybarController {
  const entry: PlaybarEntry = { mode: 'clock', duration: options.duration, onReplay: () => options.onReplay?.() };
  const detach = attachPlaybar(entry);
  let last: number | null = null;
  const draw = () => {
    const { time } = PlaybarStore.getState();
    if (time === last) return;
    last = time;
    options.onTime(time);
  };
  const unsubscribe = PlaybarStore.subscribe(draw);
  draw();
  let destroyed = false;
  return {
    get time() {
      return PlaybarStore.getState().time;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      detach();
    },
  };
}

/** Replay only: no play bar; the title bar's replay button calls `onReplay`, as does a finished change in a Transition control (#58). For a page that can't render at a given time. */
export function createPlaybarReplay(onReplay: () => void): { destroy(): void } {
  const detach = attachPlaybar({ mode: 'replay', onReplay });
  return { destroy: detach };
}
