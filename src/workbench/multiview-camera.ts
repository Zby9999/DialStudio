type Point = { x: number; y: number };
type View = Point & { zoom: number };

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

// Positions are screen pixels relative to the viewport centre. Only the board transform changes
// during a gesture. The fitted size can be smaller than the layout on an unusually dense board.
export function createCamera(element: HTMLElement, board: HTMLElement, open: (id: string) => void) {
  const pointers = new Map<number, Point>();
  let pressed: HTMLButtonElement | null = null;
  let dragging = false;
  let pinch: { view: View; anchor: Point & { distance: number } } | undefined;
  let view = { x: 0, y: 0, zoom: 1 };
  let width = 0, height = 0, fitScale = 1;
  const events = new AbortController();
  const { signal } = events;

  function move(zoom: number, x: number, y: number) {
    const w = element.clientWidth, h = element.clientHeight;
    const mx = (w + width * zoom) / 2 - Math.min(92, w * 0.35);
    const my = (h + height * zoom) / 2 - Math.min(75, h * 0.32);
    view = { zoom, x: clamp(x, mx), y: clamp(y, my) };
    const dx = (w - width * zoom) / 2 + view.x;
    const dy = (h - height * zoom) / 2 + view.y;
    board.style.transform = `translate(${dx}px, ${dy}px) scale(${zoom * fitScale})`;
  }

  function relative(x: number, y: number): Point {
    const box = element.getBoundingClientRect();
    return { x: x - box.left - box.width / 2, y: y - box.top - box.height / 2 };
  }

  function zoomFrom(start: View, anchor: Point, point: Point, factor: number) {
    const zoom = Math.max(0.4, Math.min(3.5, start.zoom * factor));
    const ratio = zoom / start.zoom;
    move(zoom, point.x + (start.x - anchor.x) * ratio, point.y + (start.y - anchor.y) * ratio);
  }

  element.addEventListener('wheel', event => {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : 1;
    const dx = event.deltaX * (event.deltaMode === 2 ? element.clientWidth : unit);
    const dy = event.deltaY * (event.deltaMode === 2 ? element.clientHeight : unit);
    if (event.ctrlKey || event.metaKey) {
      const anchor = relative(event.clientX, event.clientY);
      zoomFrom(view, anchor, anchor, Math.exp(-clamp(dy * 0.01, 0.58)));
    } else if (event.shiftKey && !dx) {
      move(view.zoom, view.x - dy, view.y);
    } else {
      move(view.zoom, view.x - dx, view.y - dy);
    }
  }, { passive: false, signal });

  function midpoint() {
    const [a, b] = pointers.values();
    const centre = relative((a.x + b.x) / 2, (a.y + b.y) / 2);
    return { ...centre, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  const tile = (event: Event) => (event.target as Element).closest('button');
  element.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    event.preventDefault();
    element.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      pressed = tile(event);
      element.focus({ preventScroll: true });
    } else {
      // Both fingers report separately. Keep a fixed baseline even when zoom hits its limit.
      dragging = true;
      pinch = { view, anchor: midpoint() };
    }
  }, { signal });

  element.addEventListener('pointermove', event => {
    const point = pointers.get(event.pointerId);
    if (!point) return;
    const dx = event.clientX - point.x;
    const dy = event.clientY - point.y;
    if (!dragging && Math.hypot(dx, dy) < 5) return;
    dragging = true;
    element.classList.add('is-dragging');
    point.x = event.clientX;
    point.y = event.clientY;
    if (pinch) {
      const end = midpoint();
      zoomFrom(pinch.view, pinch.anchor, end, end.distance / pinch.anchor.distance);
    } else {
      move(view.zoom, view.x + dx, view.y + dy);
    }
  }, { signal });

  function reset() {
    for (const id of pointers.keys()) {
      if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
    }
    pointers.clear();
    element.classList.remove('is-dragging');
    dragging = false;
    pressed = null;
    pinch = undefined;
  }

  function release(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    pinch = undefined;
    if (pointers.size) return;
    const button = pressed;
    const activate = !dragging && event.type === 'pointerup';
    reset();
    if (activate && button && board.contains(button)) open(button.dataset.work!);
  }
  element.addEventListener('pointerup', release, { signal });
  element.addEventListener('pointercancel', release, { signal });
  element.addEventListener('lostpointercapture', release, { signal });
  // Pointer clicks are captured on the viewport. Native keyboard and assistive clicks target the button.
  element.addEventListener('click', event => {
    const button = tile(event);
    if (!event.detail && button) open(button.dataset.work!);
  }, { signal });
  element.addEventListener('dblclick', event => {
    if (!tile(event)) move(1, 0, 0);
  }, { signal });

  element.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const centre = { x: 0, y: 0 };
    const { zoom, x, y } = view;
    switch (event.key) {
      case '+': case '=': zoomFrom(view, centre, centre, 1.25); break;
      case '-': zoomFrom(view, centre, centre, 0.8); break;
      case '0': case 'Home': move(1, 0, 0); break;
      case 'ArrowLeft': move(zoom, x + 45, y); break;
      case 'ArrowRight': move(zoom, x - 45, y); break;
      case 'ArrowUp': move(zoom, x, y + 45); break;
      case 'ArrowDown': move(zoom, x, y - 45); break;
      default: return;
    }
    event.preventDefault();
  }, { signal });

  let restoring = false;
  element.addEventListener('focusin', event => {
    const button = tile(event);
    if (!button || restoring || pointers.size) return;
    const b = button.getBoundingClientRect();
    const v = element.getBoundingClientRect();
    if (b.left < v.left || b.top < v.top || b.right > v.right || b.bottom > v.bottom) {
      move(view.zoom, view.x + v.x - b.x + (v.width - b.width) / 2, view.y + v.y - b.y + (v.height - b.height) / 2);
    }
  }, { signal });

  return {
    resize(w: number, h: number, scale: number) {
      const x = width ? view.x * w * scale / width : 0;
      const y = height ? view.y * h * scale / height : 0;
      width = w * scale;
      height = h * scale;
      fitScale = scale;
      move(view.zoom, x, y);
    },
    focus(target: HTMLElement) {
      restoring = true;
      target.focus({ preventScroll: true });
      restoring = false;
    },
    reset,
    destroy() {
      reset();
      events.abort();
    },
  };
}
