import { iconElement } from '../dial-icon';
import { createCamera } from './multiview-camera';
import { layoutCovers } from './multiview-layout';

export type MultiviewCover = { id: string; title: string; aspect: number; src?: string };

export const multiviewStyles = `
.dialkit-root.dialstudio-multiview {
  position: absolute; inset: 0; overflow: clip; background: var(--dialstudio-surround);
  touch-action: none; overscroll-behavior: contain; user-select: none; cursor: grab; outline: none;
}
.dialstudio-multiview-board { position: absolute; top: 0; left: 0; transform-origin: 0 0; }
.dialstudio-multiview-work {
  position: absolute; display: block; appearance: none; margin: 0; padding: 0; border: 0;
  background: none; cursor: pointer; text-align: left; color: var(--dial-text-label);
  font: var(--dial-font-weight-title) var(--dial-font-size-section)/15px var(--dial-font-ui);
  letter-spacing: var(--dial-letter-spacing-title); border-radius: var(--dial-radius); outline: none;
}
.dialstudio-multiview.is-dragging, .dialstudio-multiview.is-dragging .dialstudio-multiview-work { cursor: grabbing; }
.dialstudio-multiview-cover {
  display: block; position: relative; width: 100%; overflow: hidden; border-radius: var(--dial-radius);
  background: var(--dial-glass-bg); box-shadow: var(--dial-shadow-collapsed);
}
.dialstudio-multiview-cover img {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; pointer-events: none;
}
.dialstudio-multiview-cover::after {
  content: ""; position: absolute; inset: 0; pointer-events: none; border-radius: inherit;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dial-text-primary) 7%, transparent);
}
.dialstudio-multiview-work:is(:hover, :focus-visible) .dialstudio-multiview-cover {
  box-shadow: 0 0 0 2px var(--dialstudio-surround), 0 0 0 3px var(--dial-focus-ring), var(--dial-shadow-dropdown);
}
.dialstudio-multiview-open {
  position: absolute; top: var(--dial-control-padding-x); right: var(--dial-control-padding-x);
  width: var(--dial-row-height); height: var(--dial-row-height); display: grid; place-items: center;
  background: var(--dial-surface); color: var(--dial-text-primary); border-radius: var(--dial-radius); opacity: 0;
}
.dialstudio-multiview-open svg { width: 16px; height: 16px; }
.dialstudio-multiview-open:hover { background: var(--dial-surface-hover); color: var(--dial-text-focus); }
.dialstudio-multiview-work:is(:hover, :focus-visible) .dialstudio-multiview-open { opacity: 1; }
.dialstudio-multiview-work[data-mini] .dialstudio-multiview-open { top: 3px; right: 3px; width: 20px; height: 20px; }
.dialstudio-multiview-name {
  display: block; height: 15px; padding: 6px 1px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dialstudio-multiview-work[data-mini] .dialstudio-multiview-name { font-size: var(--dial-font-size-caption); }
.dialstudio-multiview-name[data-wrap] {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
  height: 26px; font-size: var(--dial-font-size-caption); line-height: 13px; white-space: normal; overflow-wrap: anywhere;
}
@media (prefers-reduced-motion: no-preference) {
  .dialstudio-multiview-cover { transition: box-shadow 150ms; }
  .dialstudio-multiview-open { transition: opacity 150ms, background-color 150ms; }
}
@media (forced-colors: active) {
  .dialstudio-multiview-work:focus-visible { outline: 2px solid Highlight; }
}
`;

function makeTile(doc: Document, id: string) {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'dialstudio-multiview-work';
  button.dataset.work = id;
  const cover = doc.createElement('span');
  cover.className = 'dialstudio-multiview-cover';
  const image = doc.createElement('img');
  image.alt = '';
  image.draggable = false;
  image.decoding = 'async';
  image.hidden = true;
  image.onload = () => { image.hidden = false; };
  image.onerror = () => { image.hidden = true; };
  const arrow = doc.createElement('span');
  arrow.className = 'dialstudio-multiview-open';
  arrow.append(iconElement('arrow-up-right', undefined, doc));
  const name = doc.createElement('span');
  name.className = 'dialstudio-multiview-name';
  cover.append(image, arrow);
  button.append(cover, name);
  return { button, cover, image, name, aspect: 0, src: undefined as string | undefined };
}

export function createMultiview(doc: Document, open: (id: string) => void) {
  const element = doc.createElement('section');
  element.className = 'dialkit-root dialstudio-multiview';
  element.setAttribute('aria-label', 'Multiview');
  element.tabIndex = -1;
  element.hidden = true;
  const board = doc.createElement('div');
  board.className = 'dialstudio-multiview-board';
  element.append(board);
  const camera = createCamera(element, board, open);
  let tiles = new Map<string, ReturnType<typeof makeTile>>();
  let lastWidth = 0, lastHeight = 0;
  let dirty = true;

  function layout() {
    if (element.hidden) return;
    const w = element.clientWidth, h = element.clientHeight;
    if (!w || !h || (!dirty && w === lastWidth && h === lastHeight)) return;
    lastWidth = w;
    lastHeight = h;
    dirty = false;
    const narrow = w < 515;
    const gap = narrow ? 8 : 12;
    const px = narrow ? 14 : Math.round(Math.max(20, Math.min(60, w * 0.035)));
    const py = narrow ? 13 : Math.round(Math.max(16, Math.min(48, h * 0.045)));
    const width = Math.max(1, w - 2 * px), height = Math.max(1, h - 2 * py);
    // Leave room for captions even with hundreds of Works or a tiny viewport. The camera scales
    // the board down uniformly so fit still shows every Work.
    const scale = Math.max(1, Math.sqrt(tiles.size * 90 ** 2 / (width * height)));
    const items = [...tiles.values()];
    const formats = items.map(({ aspect }) => ({ aspect, caption: 21 }));
    function arrange() {
      const plan = layoutCovers(formats, width * scale, height * scale, gap);
      plan.frames.forEach(({ x, y, width }, i) => {
        const { button, name, aspect } = items[i];
        button.style.left = `${x}px`;
        button.style.top = `${y}px`;
        button.style.width = `${width}px`;
        button.toggleAttribute('data-mini', width < 56 || width / aspect < 42);
        name.toggleAttribute('data-wrap', formats[i].caption > 21);
      });
      return plan;
    }
    let plan = arrange();
    // Measure the actual title face in a single read pass. Two 13px lines replace one 15px line.
    let wrapped = false;
    items.forEach(({ name }, i) => {
      if (name.textContent?.includes(' ') && name.scrollWidth > name.clientWidth) {
        formats[i].caption = 32;
        wrapped = true;
      }
    });
    if (wrapped) plan = arrange();
    board.style.width = `${plan.width}px`;
    board.style.height = `${plan.height}px`;
    camera.resize(plan.width, plan.height, Math.min(1, width / plan.width, height / plan.height));
  }
  const observer = new ResizeObserver(layout);
  observer.observe(element);

  function update(covers: readonly MultiviewCover[]) {
    const next = new Map<string, ReturnType<typeof makeTile>>();
    for (const { id, title, aspect, src } of covers) {
      const tile = tiles.get(id) ?? makeTile(doc, id);
      const { button, name, image } = tile;
      const current = board.children[next.size];
      if (current !== button) {
        board.insertBefore(button, current ?? null);
        dirty = true;
      }
      if (name.textContent !== title) {
        name.textContent = title;
        dirty = true;
      }
      const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
      if (tile.aspect !== ratio) {
        tile.aspect = ratio;
        tile.cover.style.aspectRatio = String(tile.aspect);
        dirty = true;
      }
      if (tile.src !== src) {
        tile.src = src;
        if (src) image.src = src;
        else {
          image.hidden = true;
          image.removeAttribute('src');
        }
      }
      next.set(id, tile);
    }
    for (const [id, tile] of tiles) {
      if (!next.has(id)) {
        tile.button.remove();
        dirty = true;
      }
    }
    tiles = next;
    if (dirty) layout();
  }

  return {
    element,
    update,
    distance(id: string) {
      const box = tiles.get(id)!.button.getBoundingClientRect();
      const viewport = element.getBoundingClientRect();
      const visible = box.right > viewport.left && box.left < viewport.right &&
        box.bottom > viewport.top && box.top < viewport.bottom;
      const dx = box.x + box.width / 2 - viewport.x - viewport.width / 2;
      const dy = box.y + box.height / 2 - viewport.y - viewport.height / 2;
      return Math.hypot(dx, dy) + (visible ? 0 : Number.MAX_SAFE_INTEGER / 2);
    },
    show(focusId?: string) {
      element.hidden = false;
      layout();
      camera.focus(focusId === undefined ? element : tiles.get(focusId)?.button ?? element);
    },
    hide() {
      camera.reset();
      element.hidden = true;
    },
    destroy() {
      observer.disconnect();
      camera.destroy();
      tiles.clear();
      board.replaceChildren();
      element.remove();
    },
  };
}
