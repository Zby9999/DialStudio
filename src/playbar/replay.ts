// Replay in the title bar (#58; GLOSSARY: Play bar). A page that can only start over (replay only) gets no play bar:
// the workbench's sidebar, or the floating panel of a page opened directly, has a replay button in its title bar,
// the row with the shown Subject's title and the toolbar. Replay is one callback for the whole page, so one
// button there covers every Subject and stays put whichever is shown. A page with a clock keeps replay on the bar.
import { PlaybarStore, type PlaybarStoreType } from './store';
import { iconElement } from '../dial-icon';

/** Where the title bar finds the page's play bar store: the page's own, or (in the workbench) the stage's, which changes with each load. */
export type PlaybarSource = {
  get(): PlaybarStoreType | null;
  subscribe(listener: () => void): () => void;
};

/** The page's own store, for a panel drawn by the page itself. */
export const pagePlaybar: PlaybarSource = { get: () => PlaybarStore, subscribe: () => () => {} };

export const REPLAY_LABEL = 'Replay';

/** The store the title bar replays, or null when it shows no replay button (no replay, or a clock). */
export function titleBarReplay(source: PlaybarSource): PlaybarStoreType | null {
  const store = source.get();
  return store && store.getState().mode === 'replay' ? store : null;
}

/** Call `listener` whenever `titleBarReplay(source)` may have changed. */
export function watchTitleBarReplay(source: PlaybarSource, listener: () => void): () => void {
  let stopStore = () => {};
  const bindStore = () => {
    stopStore();
    stopStore = source.get()?.subscribe(listener) ?? (() => {});
  };
  bindStore();
  const stopSource = source.subscribe(() => {
    bindStore();
    listener();
  });
  return () => {
    stopSource();
    stopStore();
  };
}

/** The button's attributes, shared by both renderers. */
export const REPLAY_CLASS = 'dialkit-toolbar-add dialstudio-replay';

/** The title bar's replay button in plain DOM (vanilla panels): in `host` while the page has replay only. */
export function mountTitleBarReplay(host: HTMLElement, source: PlaybarSource = pagePlaybar): () => void {
  const doc = host.ownerDocument;
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = REPLAY_CLASS;
  button.setAttribute('data-dialstudio-replay', '');
  button.setAttribute('aria-label', REPLAY_LABEL);
  button.title = REPLAY_LABEL;
  button.append(iconElement('replay', undefined, doc));
  button.addEventListener('click', () => titleBarReplay(source)?.replay());
  // First in the toolbar, as in React.
  const sync = () => {
    if (!titleBarReplay(source)) button.remove();
    else if (button.parentNode !== host) host.prepend(button);
  };
  const stop = watchTitleBarReplay(source, sync);
  sync();
  return () => {
    stop();
    button.remove();
  };
}
