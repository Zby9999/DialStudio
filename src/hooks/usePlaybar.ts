// The play bar from React (Ticket #24). Two hooks, one per way of taking part:
//
//   const time = usePlaybar({ duration: 2 });   // render at `time` (seconds): the bar plays, scrubs, steps frames
//   usePlaybarReplay(() => restart());          // can only start over: the bar shows replay and no progress
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { attachPlaybar } from '../playbar/page';
import { PlaybarStore, type PlaybarEntry } from '../playbar/store';

export interface UsePlaybarOptions {
  /** How long the animation is, in seconds. */
  duration: number;
  /** Runs when the bar starts over (replay), after the time is back at 0. */
  onReplay?: () => void;
}

const getTime = () => PlaybarStore.getState().time;

/** A clock: the play bar gives the time, in seconds, and the page renders at it. */
export function usePlaybar(options: UsePlaybarOptions): number {
  const onReplay = useRef(options.onReplay);
  onReplay.current = options.onReplay;
  const entry = useRef<PlaybarEntry | null>(null);
  const { duration } = options;
  useEffect(() => {
    const own: PlaybarEntry = { mode: 'clock', duration, onReplay: () => onReplay.current?.() };
    entry.current = own;
    const detach = attachPlaybar(own);
    return () => {
      entry.current = null;
      detach();
    };
    // A new duration is a new clock; the replay callback is read when it runs.
  }, [duration]);
  return useSyncExternalStore(PlaybarStore.subscribe, getTime, getTime);
}

/** Replay only: the play bar shows a replay button, which calls `onReplay`. For a page that can't render at a given time. */
export function usePlaybarReplay(onReplay: () => void): void {
  const callback = useRef(onReplay);
  callback.current = onReplay;
  useEffect(() => attachPlaybar({ mode: 'replay', onReplay: () => callback.current() }), []);
}
