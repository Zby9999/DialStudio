// The page's side of the play bar: what both adapters call to take part. In the workbench's stage the host page
// draws the bar below the stage (src/workbench/host.tsx). A page opened directly draws its own, floating at the
// bottom of the window, in development only: in production the clock simply plays and no bar is drawn.
import { isDevDefault } from '../env';
import { isInStage } from '../workbench/stage';
import { createPlaybarView, type PlaybarView } from './bar';
import { playbarKey } from './keys';
import { PlaybarStore, type PlaybarEntry } from './store';

let attached = 0;
let floating: { view: PlaybarView; stop: () => void } | null = null;

/** Take part in the play bar until the returned function runs. */
export function attachPlaybar(entry: PlaybarEntry): () => void {
  const unregister = PlaybarStore.register(entry);
  attached++;
  if (attached === 1) showFloating();
  let detached = false;
  return () => {
    if (detached) return;
    detached = true;
    unregister();
    if (--attached === 0) hideFloating();
  };
}

function showFloating(): void {
  if (!isDevDefault || typeof document === 'undefined' || isInStage() || floating) return;
  const view = createPlaybarView(document);
  view.element.setAttribute('data-floating', '');
  view.bind(PlaybarStore);

  // The same keys as in the workbench (src/playbar/keys.ts), taken before the page's own listeners.
  const claimed = new Set<string>();
  const onKey = (event: KeyboardEvent) => {
    if (event.type === 'keyup') {
      if (claimed.delete(event.code)) event.preventDefault();
      return;
    }
    const key = PlaybarStore.getState().mode === 'clock' ? playbarKey(event) : null;
    if (!key) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    claimed.add(event.code);
    if (event.repeat && key === 'toggle') return;
    if (key === 'toggle') PlaybarStore.toggle();
    else PlaybarStore.step(key === 'forward' ? 1 : -1);
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  floating = {
    view,
    stop: () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
    },
  };
  const mount = () => { if (floating?.view === view) document.body.append(view.element); };
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount, { once: true });
}

function hideFloating(): void {
  floating?.stop();
  floating?.view.destroy();
  floating = null;
}
