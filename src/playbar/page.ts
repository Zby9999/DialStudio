// The page's side of the play bar: what both adapters call to take part. In the workbench's stage the host page
// draws the bar below the stage (src/workbench/host.tsx). A page opened directly draws its own, floating at the
// bottom of the window, in development only: in production the clock simply plays and no bar is drawn.
import { isDevDefault } from '../env';
import { isInStage } from '../workbench/stage';
import { createPlaybarView, type PlaybarView } from './bar';
import { playbarShortcuts } from './keys';
import { createWorkbenchKeys } from '../workbench/keys';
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

  // The same keys as in the workbench, claimed the same way: before the page's own listeners, keyup included.
  const keys = createWorkbenchKeys(playbarShortcuts(() => PlaybarStore));
  floating = { view, stop: keys.stop };
  const mount = () => { if (floating?.view === view) document.body.append(view.element); };
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount, { once: true });
}

function hideFloating(): void {
  floating?.stop();
  floating?.view.destroy();
  floating = null;
}
