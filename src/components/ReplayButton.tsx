// The title bar's replay button (#58, src/playbar/replay.ts) for React panels. Which store it replays comes from
// context: the page's own by default, the stage's in the workbench's sidebar.
import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
import type { PlaybarStoreType } from '../playbar/store';
import { pagePlaybar, REPLAY_CLASS, REPLAY_LABEL, titleBarReplay, watchTitleBarReplay, type PlaybarSource } from '../playbar/replay';
import { DialIcon } from './DialIcon';

export const PlaybarSourceContext = createContext<PlaybarSource>(pagePlaybar);

/** The store the title bar replays, or null when it has no replay button. */
export function useTitleBarReplay(): PlaybarStoreType | null {
  const source = useContext(PlaybarSourceContext);
  const subscribe = useCallback((listener: () => void) => watchTitleBarReplay(source, listener), [source]);
  const get = useCallback(() => titleBarReplay(source), [source]);
  return useSyncExternalStore(subscribe, get, () => null);
}

export function ReplayButton({ store }: { store: PlaybarStoreType }) {
  return (
    <button
      type="button"
      className={REPLAY_CLASS}
      data-dialstudio-replay=""
      aria-label={REPLAY_LABEL}
      title={REPLAY_LABEL}
      onClick={() => store.replay()}
    >
      <DialIcon name="replay" />
    </button>
  );
}
