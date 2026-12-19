import type { DialStore } from '../store/DialStore';
import type { Values } from '../store/variant-edits';
import { iconElement } from '../dial-icon';
import { pagePlaybar } from './stage';
import { STORE_KEYS } from './protocol';
import { capture, drawingDeadline, loaded, previewPage, waitForArtwork } from './cover';

type Snapshot = Map<string, Values>;
type Cover = { image: HTMLImageElement; key?: string };

// Only the stage advances time. A replica can register its clock after its Seed
// or change duration as it draws the new choice.
function followTime(stage: Window, replica: Window, signal: AbortSignal) {
  const live = pagePlaybar(stage);
  const preview = pagePlaybar(replica);
  if (!live || !preview) return;
  const sync = () => {
    const source = live.getState();
    const target = preview.getState();
    if (source.mode !== 'clock' || target.mode !== 'clock') return;
    const time = Math.min(source.time, target.duration);
    if (target.playing || target.time !== time) preview.seek(time);
  };
  signal.addEventListener('abort', live.subscribe(sync), { once: true });
  signal.addEventListener('abort', preview.subscribe(sync), { once: true });
  sync();
}

/** One reusable renderer for all visible Covers. Hover keeps its last painted
 * page while the next one draws. All replicas are read-only. */
export function variantRenderer(stage: HTMLIFrameElement, tools: HTMLElement, inputs: (seed: number) => Snapshot) {
  const doc = stage.ownerDocument;
  const win = doc.defaultView!;
  const work = { id: stage.dataset.dialstudioWork, url: stage.contentDocument!.URL };
  const pending = new Map<number, Snapshot>();
  const visible = new Map<number, Cover>();
  // Keep the same still of a moving Work when stepping away and straight back.
  const stills = new Map<number, { key: string; src: string }>();
  let busy = false;
  let disposed = false;
  let current: ReturnType<typeof replica> | undefined;
  type Preview = ReturnType<typeof replica> & { seed: number };
  let requested: Preview | undefined;
  let shown: Preview | undefined;
  const badge = doc.createElement('span');
  const caption = doc.createTextNode('');
  badge.append(iconElement('preview', undefined, doc), caption);

  function replica(width: number, height: number) {
    const controller = new AbortController();
    const { signal } = controller;
    const frame = previewPage(doc, work, width, height);
    const ready = loaded(frame, signal).then(async page => {
      const registry = page.defaultView as unknown as Record<symbol, typeof DialStore>;
      const until = Date.now() + 10000;
      while (!signal.aborted && Date.now() < until) {
        const store = registry[Symbol.for(STORE_KEYS.DialStore)];
        if (store?.getSeeds?.().length) return store;
        await new Promise(resolve => win.setTimeout(resolve, 32));
      }
      throw new Error('The preview did not register a Seed.');
    });
    let firstDraw = true;
    stage.parentElement!.append(frame);
    return {
      frame, signal,
      async draw(input: Snapshot) {
        const store = await ready;
        if (signal.aborted) return;
        const deadline = drawingDeadline();
        // The first paint can start a font request. Keep this wait inside the
        // draw so a timeout doesn't permanently reject the shared store promise.
        if (firstDraw) {
          await waitForArtwork(frame.contentDocument!, win, signal, deadline, 'fonts');
          if (signal.aborted) return;
          firstDraw = false;
        }
        store.renderVariant(input);
        // A visible page already follows both the stage viewport and its clock.
        if (shown?.frame === frame) return;
        if (requested?.frame === frame) {
          followTime(stage.contentWindow!, frame.contentWindow!, signal);
        }
        await waitForArtwork(frame.contentDocument!, win, signal, deadline);
        return !signal.aborted ? frame.contentDocument : null;
      },
      stop() { controller.abort(); frame.remove(); },
    };
  }

  async function drain() {
    if (busy || disposed) return;
    busy = true;
    while (!disposed && pending.size) {
      const [seed, input] = pending.entries().next().value!;
      pending.delete(seed);
      const cover = visible.get(seed)!;
      const { clientWidth: width, clientHeight: height } = stage;
      const key = cover.key!;
      const stale = () => cover.key !== key || visible.get(seed) !== cover || pending.has(seed) ||
        width !== stage.clientWidth || height !== stage.clientHeight;
      if (current && (Number(current.frame.width) !== width || Number(current.frame.height) !== height)) {
        current.stop();
        current = undefined;
      }
      const worker = current ??= replica(width, height);
      try {
        const page = await worker.draw(input);
        if (!page || stale()) continue;
        const src = await capture(page, 320, worker.signal);
        if (stale()) continue;
        stills.set(seed, { key, src });
        if (stills.size > 64) stills.delete(stills.keys().next().value!);
        cover.image.src = src;
      } catch (error) {
        if (!stale()) cover.key = undefined;
        if (worker === current) console.warn('[mallestudio] Could not draw a variant', error);
      }
    }
    busy = false;
  }

  function schedule(seed: number, cover: Cover) {
    const input = inputs(seed);
    const key = JSON.stringify([stage.clientWidth, stage.clientHeight, ...input]);
    if (cover.key === key) return;
    cover.key = key;
    // The hovered Seed can stay put while another Subject changes its picture.
    if (requested?.seed === seed) preview(seed, input);
    const still = stills.get(seed);
    if (still?.key === key) {
      pending.delete(seed);
      cover.image.src = still.src;
      return;
    }
    pending.set(seed, input);
    void drain();
  }

  // Another Subject's Seed can change every picture. Only draw the ones whose
  // actual inputs changed, including edits that became inactive before this frame.
  function refresh() {
    for (const [seed, cover] of visible) schedule(seed, cover);
  }

  function render(seed: number, frame: HTMLElement) {
    const image = doc.createElement('img');
    image.alt = '';
    image.draggable = false;
    frame.append(image);
    const cover = { image };
    visible.set(seed, cover);
    schedule(seed, cover);
    return () => {
      pending.delete(seed);
      visible.delete(seed);
      // An in-place layout refresh removes and recreates the Covers in one turn.
      queueMicrotask(() => {
        if (!visible.size) {
          current?.stop();
          current = undefined;
        }
      });
    };
  }

  function preview(seed: number | null, input?: Snapshot) {
    if (requested !== shown) requested?.stop();
    if (seed === null || disposed) {
      shown?.stop();
      shown = requested = undefined;
      badge.remove();
      return;
    }
    const next = requested = shown?.seed === seed ? shown : { seed, ...replica(stage.clientWidth, stage.clientHeight) };
    void next.draw(input ?? inputs(seed)).then(page => {
      if (!page || requested !== next) return;
      next.frame.setAttribute('data-dialstudio-peek', '');
      caption.data = 'Preview Seed ' + (seed < 0 ? '−' : '') + String(Math.abs(seed)).padStart(3, '0');
      if (!shown) tools.append(badge);
      shown?.stop();
      shown = next;
    }).catch(error => {
      if (requested !== next) return;
      if (next !== shown) {
        next.stop();
        requested = undefined;
      }
      console.warn('[mallestudio] Could not preview a variant', error);
    });
  }

  function destroy() {
    disposed = true;
    preview(null);
    pending.clear();
    visible.clear();
    current?.stop();
    current = undefined;
    stills.clear();
  }

  return { render, preview, refresh, destroy };
}
