// The play bar's view (GLOSSARY: Play bar), plain DOM so the workbench's host page and a page opened directly draw the
// same one. It shows a store's state and drives it; the store may live in another document (the stage's), so it
// is reached only through its methods.
import type { PlaybarState, PlaybarStoreType } from './store';
import { iconElement } from '../dial-icon';
import { REPLAY_LABEL } from './replay';

export type PlaybarView = {
  element: HTMLElement;
  /** Show and drive `store`, or nothing (the bar hides). */
  bind(store: PlaybarStoreType | null): void;
  destroy(): void;
};

/** `1.25s`: seconds with two decimals, enough to tell frames apart at a glance. */
export function formatPlaybarTime(time: number): string {
  return `${Math.max(0, time).toFixed(2)}s`;
}

export function createPlaybarView(doc: Document): PlaybarView {
  const element = doc.createElement('div');
  // `.dialkit-root` for the --dial-* variables, like the sidebar.
  element.className = 'dialkit-root dialstudio-playbar';
  element.setAttribute('data-dialstudio-playbar', '');
  element.setAttribute('role', 'toolbar');
  element.setAttribute('aria-label', 'Play bar');
  element.hidden = true;

  const button = (name: string, label: string, icon: 'play' | 'replay') => {
    const el = doc.createElement('button');
    el.type = 'button';
    el.className = 'dialstudio-playbar-button';
    el.dataset.playbar = name;
    el.setAttribute('aria-label', label);
    el.title = label;
    el.append(iconElement(icon, undefined, doc));
    return el;
  };
  const toggle = button('toggle', 'Play', 'play');
  const replay = button('replay', REPLAY_LABEL, 'replay');

  const track = doc.createElement('div');
  track.className = 'dialstudio-playbar-track';
  track.dataset.playbar = 'track';
  const fill = doc.createElement('div');
  fill.className = 'dialstudio-playbar-fill';
  const thumb = doc.createElement('div');
  thumb.className = 'dialstudio-playbar-thumb';
  // The time by the pointer, shown while dragging.
  const scrub = doc.createElement('output');
  scrub.className = 'dialstudio-playbar-scrub';
  scrub.hidden = true;
  track.append(fill, thumb, scrub);

  const readout = doc.createElement('output');
  readout.className = 'dialstudio-playbar-time';
  readout.dataset.playbar = 'time';
  element.append(toggle, replay, track, readout);

  let store: PlaybarStoreType | null = null;
  let unsubscribe: (() => void) | null = null;

  const render = (state: PlaybarState) => {
    // Only a clock has a bar: replay only is a button in the title bar instead (#58, replay.ts).
    element.hidden = state.mode !== 'clock';
    element.dataset.mode = state.mode ?? '';
    const clock = state.mode === 'clock';
    toggle.hidden = !clock;
    track.hidden = !clock;
    readout.hidden = !clock;
    if (!clock) return;
    const label = state.playing ? 'Pause' : 'Play';
    toggle.setAttribute('aria-label', label);
    toggle.title = `${label} (Space)`;
    const icon = state.playing ? 'pause' : 'play';
    if (toggle.firstElementChild?.getAttribute('data-icon') !== icon) toggle.replaceChildren(iconElement(icon, undefined, doc));
    const fraction = state.duration > 0 ? state.time / state.duration : 0;
    const percent = `${fraction * 100}%`;
    fill.style.width = percent;
    thumb.style.left = percent;
    readout.textContent = `${formatPlaybarTime(state.time)} / ${formatPlaybarTime(state.duration)}`;
    // As wide as its characters at the width of a zero: the face may have no tabular figures, and a readout that
    // narrows as the time runs would move the track beside it.
    readout.style.minWidth = `${readout.textContent.length}ch`;
    scrub.style.left = percent;
    scrub.textContent = formatPlaybarTime(state.time);
  };

  // Scrubbing: a press anywhere on the track jumps there, and a drag seeks on every pointer event, straight to the
  // pointer's time. Nothing eases or waits for a frame, so the page draws the pointer's time in its next frame.
  let dragging: number | null = null;
  const seekTo = (event: PointerEvent) => {
    if (!store) return;
    const rect = track.getBoundingClientRect();
    const fraction = rect.width > 0 ? Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) : 0;
    store.seek(fraction * store.getState().duration);
  };
  const endDrag = (event: PointerEvent) => {
    if (dragging !== event.pointerId) return;
    dragging = null;
    scrub.hidden = true;
    delete element.dataset.scrubbing;
  };
  track.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !store) return;
    event.preventDefault();
    dragging = event.pointerId;
    try {
      track.setPointerCapture(event.pointerId);
    } catch {}
    element.dataset.scrubbing = '';
    scrub.hidden = false;
    seekTo(event);
  });
  track.addEventListener('pointermove', (event) => {
    if (dragging === event.pointerId) seekTo(event);
  });
  track.addEventListener('pointerup', endDrag);
  track.addEventListener('pointercancel', endDrag);
  track.addEventListener('lostpointercapture', endDrag);

  toggle.addEventListener('click', () => store?.toggle());
  replay.addEventListener('click', () => store?.replay());

  return {
    element,
    bind(next) {
      unsubscribe?.();
      unsubscribe = null;
      store = next;
      if (!next) {
        element.hidden = true;
        return;
      }
      unsubscribe = next.subscribe(() => render(next.getState()));
      render(next.getState());
    },
    destroy() {
      unsubscribe?.();
      unsubscribe = null;
      store = null;
      element.remove();
    },
  };
}
