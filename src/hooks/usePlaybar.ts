// The play bar from React (Ticket #24). Two hooks, one per way of taking part:
//
//   const time = usePlaybar({ duration: 2 });   // render at `time` (seconds): the bar plays, scrubs, steps frames
//   usePlaybarReplay(() => restart());          // can only start over: replay in the title bar, no bar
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
  const { duration } = options;
  // The entry as registered, which identifies it to the store, and the duration last given.
  const registered = useRef<{ entry: PlaybarEntry; duration: number } | null>(null);
  useEffect(() => {
    const entry: PlaybarEntry = { mode: 'clock', duration, onReplay: () => onReplay.current?.() };
    registered.current = { entry, duration };
    const detach = attachPlaybar(entry);
    return () => {
      registered.current = null;
      detach();
    };
    // Registered once; a new duration is an update below, which keeps the time (tuning the length must not start over).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const own = registered.current;
    if (!own || own.duration === duration) return;
    own.duration = duration;
    PlaybarStore.update(own.entry, { ...own.entry, duration } as PlaybarEntry);
  }, [duration]);
  return useSyncExternalStore(PlaybarStore.subscribe, getTime, getTime);
}

/** Replay only: no play bar; the title bar's replay button calls `onReplay`, as does a finished change in a Transition control (#58). For a page that can't render at a given time. */
export function usePlaybarReplay(onReplay: () => void): void {
  const callback = useRef(onReplay);
  callback.current = onReplay;
  useEffect(() => attachPlaybar({ mode: 'replay', onReplay: () => callback.current() }), []);
}
