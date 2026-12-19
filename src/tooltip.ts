// Dark tooltips in place of the browser's own `title` tooltips, for every titled element inside Dialkit's and
// Dialstudio's UI. Controls keep using plain `title` (so screen readers still get it as a description); while the
// pointer or keyboard focus is on one, its title moves to `data-dial-title` so the browser's tooltip never shows (a
// title the control sets meanwhile moves too, and updates ours), and ours is drawn next to it: the timeline's above,
// everything else below. One listener per document, installed by whatever mounts
// Dialkit UI there; shared by the React and vanilla renderers.

const SCOPE = '.dialkit-root, .dialstudio-workbench, [data-dialstudio-sidebar]';
const SHOW_DELAY_MS = 500;
/** Moving from one titled element to the next within this long shows the next tooltip at once. */
const WARM_MS = 400;
const GAP_PX = 6;
const EDGE_PX = 4;

type Side = 'top' | 'bottom' | 'left';

const installed = new WeakSet<Document>();

function sideFor(target: Element): Side {
  if (target.closest('.dialkit-timeline')) return 'top';
  return 'bottom';
}

/** The box to place a tooltip by. A control row is `display: contents` and has none of its own: its children's. */
function boxOf(target: Element): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
  const own = target.getBoundingClientRect();
  if (own.width || own.height) return own;
  const boxes = [...target.children].map((child) => boxOf(child)).filter((box) => box.width || box.height);
  if (!boxes.length) return own;
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const right = Math.max(...boxes.map((box) => box.right));
  const bottom = Math.max(...boxes.map((box) => box.bottom));
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

function place(tip: HTMLElement, target: Element, view: Window) {
  const r = boxOf(target);
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const vw = view.innerWidth;
  const vh = view.innerHeight;
  let side = sideFor(target);
  if (side === 'left' && r.left - GAP_PX - w < EDGE_PX) side = 'bottom';
  if (side === 'top' && r.top - GAP_PX - h < EDGE_PX) side = 'bottom';
  if (side === 'bottom' && r.bottom + GAP_PX + h > vh - EDGE_PX) side = 'top';
  let left: number;
  let top: number;
  if (side === 'left') {
    left = r.left - GAP_PX - w;
    top = r.top + (r.height - h) / 2;
  } else {
    left = r.left + (r.width - w) / 2;
    top = side === 'top' ? r.top - GAP_PX - h : r.bottom + GAP_PX;
  }
  left = Math.max(EDGE_PX, Math.min(left, vw - EDGE_PX - w));
  top = Math.max(EDGE_PX, Math.min(top, vh - EDGE_PX - h));
  // Reposition the shared overlay without moving its layout box between Tab stops.
  tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  tip.dataset.side = side;
}

/** Draws Dialkit's tooltips in `doc`, once however often it is called. */
export function installTooltips(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): void {
  if (!doc || installed.has(doc)) return;
  const view = doc.defaultView;
  if (!view) return;
  installed.add(doc);

  let tip: HTMLElement | null = null;
  let target: HTMLElement | null = null;
  let text = '';
  let timer = 0;
  let hiddenAt = 0;

  const element = () => {
    if (tip?.isConnected) return tip;
    tip = doc.createElement('div');
    tip.className = 'dialkit-root dialkit-tooltip';
    tip.style.left = tip.style.top = '0';
    tip.setAttribute('role', 'tooltip');
    tip.setAttribute('aria-hidden', 'true');
    doc.body.appendChild(tip);
    return tip;
  };

  // A title the control sets while its tooltip is up moves aside too, and becomes the tooltip's text.
  const watcher = new view.MutationObserver(() => {
    if (!target?.isConnected) return hide();
    const title = target.getAttribute('title');
    if (!title) return;
    text = title;
    target.setAttribute('data-dial-title', title);
    target.removeAttribute('title');
    if (tip?.dataset.open !== undefined) show();
  });

  const hide = () => {
    view.clearTimeout(timer);
    watcher.disconnect();
    if (target) {
      if (!target.hasAttribute('title') && text) target.setAttribute('title', text);
      target.removeAttribute('data-dial-title');
      target = null;
      text = '';
    }
    if (tip?.dataset.open !== undefined) {
      delete tip.dataset.open;
      if (tip.isConnected && tip.popover) tip.hidePopover();
      hiddenAt = view.performance.now();
    }
  };

  const show = () => {
    if (!target || !text) return;
    const node = element();
    node.textContent = text;
    // Only a target in the browser's top layer needs a second popover above it.
    // Ordinary controls keep the document tooltip and its opacity transition.
    if (node.dataset.open === undefined && typeof node.showPopover === 'function') {
      if (target.closest(':popover-open')) {
        node.popover = 'manual';
        node.showPopover();
      } else node.removeAttribute('popover');
    }
    node.dataset.open = '';
    place(node, target, view);
  };

  const begin = (next: HTMLElement, immediate: boolean) => {
    if (next === target) return;
    hide();
    const title = next.getAttribute('title');
    if (!title) return;
    target = next;
    text = title;
    next.setAttribute('data-dial-title', title);
    next.removeAttribute('title');
    watcher.observe(next, { attributes: true, attributeFilter: ['title'] });
    // Removing a picker or rebuilding its tokens need not fire pointerout. Watch only this branch.
    for (let parent = next.parentNode; parent; parent = parent.parentNode) {
      watcher.observe(parent, { childList: true });
    }
    const warm = view.performance.now() - hiddenAt < WARM_MS;
    if (immediate || warm) show();
    else timer = view.setTimeout(show, SHOW_DELAY_MS);
  };

  const titled = (node: EventTarget | null): HTMLElement | null => {
    if (!(node instanceof view.Element)) return null;
    const found = node.closest<HTMLElement>('[title], [data-dial-title]');
    return found && found.closest(SCOPE) && !(found instanceof view.HTMLIFrameElement) ? found : null;
  };

  doc.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    // Still inside the element whose tooltip is up (its title is aside, so look no further up).
    if (target && e.target instanceof view.Node && target.contains(e.target)) return;
    const next = titled(e.target);
    if (next) begin(next, false);
    else hide();
  }, true);
  doc.addEventListener('pointerout', (e) => {
    if (target && !(e.relatedTarget instanceof view.Node && target.contains(e.relatedTarget))) hide();
  }, true);
  doc.addEventListener('focusin', (e) => {
    const next = titled(e.target);
    if (next && next === e.target && next.matches(':focus-visible')) begin(next, true);
  }, true);
  doc.addEventListener('focusout', (e) => { if (e.target === target) hide(); }, true);
  doc.addEventListener('pointerdown', hide, true);
  doc.addEventListener('keydown', hide, true);
  doc.addEventListener('scroll', (e) => {
    // Scrolling a token into view can finish just after its focus or hover event.
    if (target?.matches('.dialkit-color-token:is(:focus-visible, :hover)') && e.target instanceof view.Element && e.target.contains(target)) {
      const { left, top, width, height } = boxOf(target);
      if (target.contains(doc.elementFromPoint(left + width / 2, top + height / 2))) {
        if (tip?.dataset.open !== undefined) place(tip, target, view);
        return;
      }
    }
    hide();
  }, true);
  view.addEventListener('blur', hide);
}
