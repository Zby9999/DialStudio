import { isSeed, MIN_SEED, MAX_SEED } from '../seed';
import { estimateLabelWidth } from '../label-limits';
import { iconElement } from '../dial-icon';
import { createCovers, type RenderCover } from './variants-covers';

export { variantsStyles } from './variants-styles';

type Actions = {
  select(seed: number): void;
  preview(seed: number | null): void;
  gesture(active: boolean): void;
  render: RenderCover;
};

const SLOP = 5;
let nextId = 0;

export function createVariants(doc: Document, actions: Actions) {
  const win = doc.defaultView!;
  const events = new win.AbortController();
  const { signal } = events;
  const element = doc.createElement('section');
  element.className = 'dialkit-root dialstudio-variants';
  element.setAttribute('data-dialstudio-variants', '');
  element.setAttribute('aria-label', 'Variants');

  const header = doc.createElement('header');
  const heading = doc.createElement('h2');
  heading.className = 'dialkit-folder-title';
  heading.textContent = 'Variants';
  const field = doc.createElement('label');
  field.className = 'dialkit-labeled-control';
  const label = doc.createElement('span');
  label.className = 'dialkit-labeled-control-label';
  const input = doc.createElement('input');
  input.type = 'number';
  input.inputMode = 'numeric';
  input.min = String(MIN_SEED);
  input.max = String(MAX_SEED);
  input.step = '1';
  field.append(label, input);

  const randomize = doc.createElement('button');
  randomize.type = 'button';
  randomize.className = 'dialkit-button';
  randomize.lang = 'en';
  randomize.textContent = 'Randomize';

  const strip = doc.createElement('div');
  strip.className = 'dialstudio-variants-strip';
  strip.id = 'dialstudio-variants-' + ++nextId;
  strip.tabIndex = 0;
  strip.setAttribute('role', 'listbox');
  strip.setAttribute('aria-label', 'Seed variants');
  strip.setAttribute('aria-orientation', 'horizontal');
  const fold = doc.createElement('button');
  fold.type = 'button';
  fold.className = 'dialstudio-variants-fold';
  fold.setAttribute('aria-label', 'Variants');
  fold.setAttribute('aria-controls', strip.id);
  fold.setAttribute('aria-expanded', 'true');
  fold.append(iconElement('chevron', undefined, doc));
  header.append(heading, field, randomize, fold);
  element.append(header, strip);

  const covers = createCovers(strip, actions.render);
  let selected = 0;
  let aspect = 0;
  // Fractional distance in Covers from the selected Seed to the leading edge.
  let offset = 0;
  let snap = 0;
  let scrolling = false;
  let wheelEnd = 0;
  let drag: { id: number; x: number; y: number; seed: number | null; step: number } | null = null;
  let rest: { clientX: number; clientY: number } | null = null;
  let hovered: number | null = null;
  let pointer: { x: number; y: number } | undefined;
  let previewTimer = 0;
  let previewing = false;

  function clearPreview() {
    win.clearTimeout(previewTimer);
    hovered = null;
    if (previewing) {
      previewing = false;
      actions.preview(null);
    }
  }

  function hover(e: PointerEvent) {
    if (e.pointerType === 'touch' || e.buttons || scrolling || snap) return;
    // Scrolling a Cover under a stationary pointer must not preview it.
    if (rest && Math.hypot(e.clientX - rest.clientX, e.clientY - rest.clientY) < SLOP) return;
    rest = null;
    pointer = { x: e.clientX, y: e.clientY };
    const seed = seedAt(e.target as Element);
    if (seed === selected) return clearPreview();
    if (seed === hovered) return;
    win.clearTimeout(previewTimer);
    hovered = seed;
    // A gap cancels first entry, but keeps the last preview until we leave the strip.
    if (seed === null) return;
    if (previewing) return actions.preview(seed);
    previewTimer = win.setTimeout(() => {
      if (!strip.isConnected || !strip.clientWidth) return;
      previewing = true;
      actions.preview(seed);
    }, 95);
  }

  function finish(animate = false) {
    win.clearTimeout(wheelEnd);
    win.cancelAnimationFrame(snap);
    snap = 0;
    if (drag) {
      const { id } = drag;
      drag = null;
      delete strip.dataset.dragging;
      if (strip.hasPointerCapture(id)) strip.releasePointerCapture(id);
    }
    if (scrolling) {
      scrolling = false;
      actions.gesture(false);
    }
    if (!offset) return;
    if (signal.aborted || !strip.isConnected) {
      offset = 0;
      return;
    }
    if (!animate || win.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      offset = 0;
      covers.draw(selected, offset);
      return;
    }
    const start = win.performance.now();
    const from = offset;
    function align(now: number) {
      const t = Math.min(1, Math.max(0, (now - start) / 110));
      offset = from * (1 - t) ** 3;
      covers.draw(selected, offset);
      snap = t < 1 ? win.requestAnimationFrame(align) : 0;
    }
    snap = win.requestAnimationFrame(align);
  }

  function interrupt() {
    finish();
    clearPreview();
  }

  function select(seed: number) {
    const changed = seed !== selected;
    selected = seed;
    input.value = String(seed);
    covers.draw(selected, offset);
    // Set local state first. The store can echo this exact Seed synchronously in update().
    if (changed) actions.select(seed);
  }

  function move(delta: number) {
    if (!scrolling) {
      win.cancelAnimationFrame(snap);
      snap = 0;
      input.blur();
      clearPreview();
      scrolling = true;
      actions.gesture(true);
    }
    const steps = Math.round(delta);
    offset = delta - steps;
    select((selected + steps) | 0);
  }

  function seedAt(target: Element | null) {
    const option = target?.closest<HTMLElement>('[data-seed]');
    return option && strip.contains(option) ? Number(option.dataset.seed) : null;
  }

  strip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary || drag) return;
    e.preventDefault();
    const seed = seedAt(e.pointerType === 'touch' ? doc.elementFromPoint(e.clientX, e.clientY) : e.target as Element);
    strip.focus({ preventScroll: true });
    strip.setPointerCapture(e.pointerId);
    rest = e;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, seed, step: covers.step() };
  }, { signal });
  strip.addEventListener('pointermove', (e) => {
    if (!drag) return hover(e);
    if (e.pointerId !== drag.id) return;
    if (!scrolling && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < SLOP) return;
    strip.dataset.dragging = '';
    const delta = drag.x - e.clientX;
    drag.x = e.clientX;
    move(offset + delta / drag.step);
  }, { signal });
  function release(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    const tap = !scrolling && e.type === 'pointerup' && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < SLOP;
    const { seed } = drag;
    rest = e;
    finish(true);
    if (tap && seed !== null) select(seed);
  }
  strip.addEventListener('pointerup', release, { signal });
  strip.addEventListener('pointercancel', release, { signal });
  strip.addEventListener('lostpointercapture', release, { signal });
  strip.addEventListener('pointerleave', () => {
    rest = null;
    clearPreview();
  }, { signal });
  // Pointer activation happens on release above. Keep assistive clicks without a pointer.
  strip.addEventListener('click', (e) => {
    if (e.detail) return;
    const option = (e.target as Element).closest<HTMLElement>('[data-seed]');
    if (option) {
      interrupt();
      select(Number(option.dataset.seed));
    }
  }, { signal });
  strip.addEventListener('wheel', (e) => {
    if (e.ctrlKey) return;
    e.preventDefault();
    if (drag) return;
    const raw = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (!raw) return;
    rest = e;
    const unit = e.deltaMode === 1 ? 1 / 3 : (e.deltaMode === 2 ? strip.clientWidth : 1) / covers.step();
    move(offset + raw * unit);
    win.clearTimeout(wheelEnd);
    wheelEnd = win.setTimeout(() => finish(true), 140);
  }, { passive: false, signal });
  strip.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    select((selected + (e.key === 'ArrowLeft' ? -1 : 1)) | 0);
  }, { signal });

  input.addEventListener('focus', () => input.select(), { signal });
  input.addEventListener('blur', () => {
    if (!element.isConnected) return;
    const seed = input.valueAsNumber;
    if (/^-?\d+$/.test(input.value) && isSeed(seed)) select(seed);
    else input.value = String(selected);
  }, { signal });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    if (e.key === 'Escape') input.value = String(selected);
    input.blur();
  }, { signal });

  // Touch hit testing can enlarge buttons into the gap beside the chevron.
  for (const button of [randomize, fold]) {
    button.addEventListener('touchstart', (e) => {
      const point = e.changedTouches[0];
      if (!button.contains(doc.elementFromPoint(point.clientX, point.clientY))) e.preventDefault();
    }, { passive: false, signal });
  }
  randomize.addEventListener('click', () => {
    interrupt();
    const seed = win.crypto.getRandomValues(new Int32Array(1))[0];
    select(seed === selected ? (seed + 1) | 0 : seed);
  }, { signal });
  fold.addEventListener('click', () => {
    interrupt();
    strip.hidden = !strip.hidden;
    fold.setAttribute('aria-expanded', String(!strip.hidden));
    layout();
  }, { signal });

  function layout() {
    if (signal.aborted || !element.isConnected) return;
    watchMount();
    if (!aspect) return;
    if (strip.hidden || !strip.clientWidth) {
      interrupt();
      covers.clear();
      return;
    }
    const resized = covers.measure(aspect);
    covers.draw(selected, offset, resized);
    // Keep a stationary hover through a Stage resize only while its Cover
    // remains under the pointer. Never preview a neighbour that moved under it.
    if ((hovered !== null || previewing) && pointer) {
      const hit = doc.elementFromPoint(pointer.x, pointer.y);
      if (!strip.contains(hit) || seedAt(hit) !== hovered) clearPreview();
    }
  }

  // End the undo step before another control handles a press, even between wheel events.
  win.addEventListener('pointerdown', (e) => {
    if (!drag || !strip.contains(e.target as Node)) interrupt();
  }, { capture: true, signal });
  win.addEventListener('keydown', interrupt, { capture: true, signal });
  win.addEventListener('blur', interrupt, { signal });
  const resize = new win.ResizeObserver(layout);
  resize.observe(strip);
  // Observe only the mount path, not changes inside the sidebar or the Covers.
  // A parent may call update before mounting. In that case the first resize connects us.
  const disconnected = new win.MutationObserver(() => {
    if (!element.isConnected) destroy();
    else watchMount();
  });
  function watchMount() {
    disconnected.disconnect();
    for (let node = element.parentNode; node; node = node.parentNode) {
      disconnected.observe(node, { childList: true });
    }
  }

  function destroy() {
    if (signal.aborted) return;
    events.abort();
    resize.disconnect();
    disconnected.disconnect();
    interrupt();
    covers.clear();
    element.remove();
  }

  return {
    element,
    update(seed: number, ratio: number, name = 'Seed', hint = '', fixedAspect = true) {
      if (signal.aborted) return;
      if (label.textContent !== name) {
        label.textContent = name;
        header.toggleAttribute('data-wide', estimateLabelWidth(name) > 3);
      }
      if (field.title !== hint) field.title = hint;
      strip.toggleAttribute('data-portrait', fixedAspect && ratio < 1);
      if (seed === selected && ratio === aspect) return;
      if (seed !== selected) interrupt();
      else finish();
      // Keep an in-progress edit across resizes. An untouched field must follow
      // another tab or the CLI, or blurring it would write the old Seed back.
      if (doc.activeElement !== input || input.value === String(selected)) input.value = String(seed);
      selected = seed;
      aspect = ratio;
      layout();
    },
    refresh() {
      if (!signal.aborted && strip.isConnected && strip.clientWidth) covers.draw(selected, offset, true);
    },
    destroy,
  };
}
