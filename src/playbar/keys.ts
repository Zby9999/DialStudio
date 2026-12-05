// The play bar's keys (Ticket #24): Space plays and pauses, ← and → step one frame. While a page has a clock, the
// bar takes these keys wherever focus is (the stage or the sidebar), before the page sees them, except a key
// pressed on a control, which stays that control's: a text field, a button, a slider in the sidebar or on the
// page. A page with a play bar that wants Space or the arrows for itself gets them on its own controls only.
import { INTERACTIVE, type WorkbenchShortcut } from '../workbench/keys';
import type { PlaybarStoreType } from './store';

export type PlaybarKey = 'toggle' | 'back' | 'forward';

const KEYS: Record<string, PlaybarKey> = { Space: 'toggle', ArrowLeft: 'back', ArrowRight: 'forward' };

/** What `event` asks of the play bar, if anything. Works for events from another document (the stage). */
export function playbarKey(event: KeyboardEvent): PlaybarKey | null {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return null;
  const key = KEYS[event.code];
  if (!key) return null;
  // Duck-typed: an element of the stage's document is not an `Element` of this one.
  const target = event.target as { closest?: (selector: string) => unknown } | null;
  if (typeof target?.closest === 'function' && target.closest(INTERACTIVE) && !target.closest('[data-dialstudio-playbar]')) return null;
  return key;
}

/**
 * The play bar's keys as workbench shortcuts (src/workbench/keys.ts), for whichever store `store()` gives now. Taken
 * only while it is a clock: a replay-only bar leaves Space and the arrows to the page. Arrows repeat while held.
 */
export function playbarShortcuts(store: () => PlaybarStoreType | null): WorkbenchShortcut[] {
  const shortcut = (key: PlaybarKey, run: (store: PlaybarStoreType) => void, repeat = false): WorkbenchShortcut => ({
    match: (event) => store()?.getState().mode === 'clock' && playbarKey(event) === key,
    run: () => {
      const now = store();
      if (now) run(now);
    },
    repeat,
  });
  return [
    shortcut('toggle', (s) => s.toggle()),
    shortcut('back', (s) => s.step(-1), true),
    shortcut('forward', (s) => s.step(1), true),
  ];
}
