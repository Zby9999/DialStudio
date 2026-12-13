// A local coordinate system around the selected Seed keeps the strip precise even at the
// signed 32-bit boundary. Only the Covers intersecting the viewport have a renderer.
export type RenderCover = (seed: number, frame: HTMLElement) => void | (() => void);

type Cover = {
  option: HTMLButtonElement;
  frame: HTMLElement;
  cleanup?: ReturnType<RenderCover>;
};

const GAP = 6;

export function createCovers(strip: HTMLElement, render: RenderCover) {
  const doc = strip.ownerDocument;
  const win = doc.defaultView!;
  const covers = new Map<number, Cover>();
  let width = 0;
  let size = 0;
  let height = 0;

  function add(seed: number, before: ChildNode | null): Cover {
    const option = doc.createElement('button');
    option.type = 'button';
    option.tabIndex = -1;
    option.className = 'dialstudio-variant';
    option.dataset.seed = String(seed);
    option.id = strip.id + '-' + seed;
    option.setAttribute('role', 'option');
    const frame = doc.createElement('span');
    frame.className = 'dialstudio-variant-cover';
    frame.setAttribute('aria-hidden', 'true');
    const caption = doc.createElement('span');
    caption.className = 'dialstudio-variant-caption';
    // Portrait Covers can be narrower than a long Seed. Keep the sign and the
    // distinguishing last digits visible by truncating the digits from the left.
    if (seed < 0) caption.append('−');
    const digits = doc.createElement('bdi');
    digits.dir = 'rtl';
    digits.textContent = String(Math.abs(seed)).padStart(3, '0');
    caption.append(digits);
    option.setAttribute('aria-label', 'Seed ' + caption.textContent);
    option.append(frame, caption);
    strip.insertBefore(option, before);
    const cover = { option, frame };
    covers.set(seed, cover);
    return cover;
  }

  function remove(seed: number, cover: Cover) {
    covers.delete(seed);
    cover.cleanup?.();
    cover.option.remove();
  }

  function clear() {
    covers.forEach((cover, seed) => remove(seed, cover));
    strip.removeAttribute('aria-activedescendant');
  }

  function measure(aspect: number) {
    width = strip.clientWidth;
    const maxHeight = parseFloat(win.getComputedStyle(strip).getPropertyValue('--cover-height'));
    const next = Math.min(maxHeight * aspect, width - GAP);
    const resized = size !== next || height !== next / aspect;
    size = next;
    height = size / aspect;
    return resized;
  }

  function draw(selected: number, offset: number, refresh = false) {
    if (!(size > 0) || strip.hidden) return clear();
    const step = size + GAP;
    const dpr = win.devicePixelRatio;
    const visible = new Map<number, number>();
    for (let i = -1; i <= Math.ceil(width / step); i++) {
      // The 3px selection outline and the strip's 5px gutter align with the heading.
      const left = Math.round((GAP / 2 + (i - offset) * step) * dpr) / dpr;
      if (left >= width) break;
      if (left + size > 0) visible.set((selected + i) | 0, left);
    }
    for (const [seed, cover] of covers) {
      if (!visible.has(seed)) remove(seed, cover);
    }

    let before = strip.firstChild;
    for (const [seed, left] of visible) {
      const existing = covers.get(seed);
      const cover = existing ?? add(seed, before);
      const { option, frame } = cover;
      before = option.nextSibling;
      option.style.transform = `translateX(${left}px)`;
      option.setAttribute('aria-selected', String(seed === selected));
      if (!existing || refresh) {
        cover.cleanup?.();
        frame.replaceChildren();
        option.style.width = `${size}px`;
        frame.style.height = `${height}px`;
        cover.cleanup = render(seed, frame);
      }
    }
    strip.setAttribute('aria-activedescendant', strip.id + '-' + selected);
  }

  return { measure, draw, clear, step: () => size + GAP };
}
