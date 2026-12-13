// The workbench's host page (docs/adr/0004): the stage, an iframe holding the page, and the sidebar
// beside it, which pushes the stage aside instead of covering it. Bundled on its own with React
// (dist/workbench/browser.js), so it needs nothing from the project's bundler; the dev server serves
// it at /__dialstudio (src/vite/index.ts, src/workbench/html.ts).
// First: the store forwarders must be in place before any store code in this bundle runs.
import { bindStage } from './forward';
import { createRoot, type Root } from 'react-dom/client';
import { listenForShortcuts } from '../shortcut-utils';
import { SOURCE_WRITER_EVENT } from '../writer/protocol';
import { createWorkbenchKeys, isRedo, isToggleSidebar, isUndo } from './keys';
import { DialStore } from '../store/DialStore';
import { PLAYBAR_STORE_KEY, SIDEBAR_CLOSED_ATTRIBUTE, STAGE_ASPECT_ATTRIBUTE, STAGE_ATTRIBUTE, WORKBENCH_PATH } from './protocol';
import { notAnAspect, parseStageAspect } from './aspect';
import { warnOnce } from '../store/shared';
import { createPlaybarView } from '../playbar/bar';
import { installTooltips } from '../tooltip';
import { playbarShortcuts } from '../playbar/keys';
import { PLAYBAR_READY_EVENT, type PlaybarStoreType } from '../playbar/store';
import type { PlaybarSource } from '../playbar/replay';
import { WorkbenchSidebar } from './Sidebar';
import { iconElement } from '../dial-icon';
import { registerPopupStage } from '../dom-root';
import type { StudioWork } from '../studio/types';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const TOGGLE_KEYS = isMac ? '⌘\\' : 'Ctrl+\\';
const NO_DIALSTUDIO = 'The page in the stage does not load Dialstudio.';
/** How long a page may take after `load` to create its store before the sidebar says it has none. */
const NOTE_AFTER_MS = 3000;
/** The declared aspect as width / height, on the stage area, for the layout in html.ts. */
const ASPECT_PROPERTY = '--dialstudio-stage-aspect';

/** A page path under the dev server's base; anything else falls back to the base. */
function pagePath(requested: string | null, base: string): string {
  return requested && requested.startsWith('/') && !requested.startsWith('//') ? requested : base;
}

function button(doc: Document, className: string, label: string, role: 'collapse' | 'expand'): HTMLButtonElement {
  const el = doc.createElement('button');
  el.type = 'button';
  // A Dialkit root of its own: outside the panel, it would otherwise miss the theme's variables (icon stroke, corner
  // and tint, row height, radius) and draw with their fallbacks.
  el.className = `dialkit-root ${className}`;
  el.setAttribute('aria-label', label);
  el.title = `${label} (${TOGGLE_KEYS})`;
  el.append(iconElement(role, undefined, doc));
  return el;
}

/** The workbench's elements: the stage on the left, the sidebar on the right, and the button that brings a collapsed sidebar back. */
function buildLayout(container: HTMLElement) {
  const doc = container.ownerDocument;
  const stage = doc.createElement('iframe');
  stage.setAttribute(STAGE_ATTRIBUTE, '');
  stage.className = 'dialstudio-stage';
  stage.title = 'Stage';
  // Where the stage may go; a stage with a fixed aspect is centred in it (Ticket #18).
  const stageFrame = doc.createElement('div');
  stageFrame.className = 'dialstudio-stage-frame';
  stageFrame.append(stage);
  const stageArea = doc.createElement('main');
  stageArea.className = 'dialstudio-stage-area';
  // The play bar (Ticket #24) below the stage, in the stage area: it shortens the stage, so it covers none of the page.
  const playbar = createPlaybarView(doc);
  stageArea.append(stageFrame, playbar.element);

  const sidebar = doc.createElement('aside');
  sidebar.className = 'dialstudio-sidebar';
  sidebar.setAttribute('data-dialstudio-sidebar', '');
  sidebar.setAttribute('aria-label', 'Sidebar');
  const header = doc.createElement('div');
  header.className = 'dialstudio-sidebar-header';
  const collapse = button(doc, 'dialstudio-sidebar-toggle', 'Collapse sidebar', 'collapse');
  header.append(collapse);
  const content = doc.createElement('div');
  content.className = 'dialstudio-sidebar-content';
  sidebar.append(header, content);

  const expand = button(doc, 'dialstudio-sidebar-expand', 'Expand sidebar', 'expand');
  container.classList.add('dialstudio-workbench');
  container.append(stageArea, sidebar, expand);
  return { stage, stageArea, sidebar, content, collapse, expand, playbar };
}

export function mountWorkbench(container: HTMLElement): void {
  const base = container.dataset.base || '/';
  installTooltips(container.ownerDocument);
  const requested = new URLSearchParams(window.location.search).get('work');
  if (requested === null) mountPage(container, base);
  else void openWork(container, base, requested);
}

/** Resolve a named deep link before creating a writable page. The page URL
 * comes only from the checked manifest. Never fall back to the implicit Work. */
async function openWork(container: HTMLElement, base: string, id: string) {
  const report = document.createElement('p');
  report.className = 'dialkit-root dialstudio-sidebar-note';
  report.setAttribute('role', 'alert');
  async function resolve() {
    if (!container.isConnected) return;
    let works: StudioWork[];
    try {
      const response = await fetch(`${base}${WORKBENCH_PATH}/studio.json?work=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.works)) throw new Error(data.error || 'Invalid Studio manifest.');
      works = data.works;
    } catch (error) {
      report.textContent = (error instanceof Error ? error.message : String(error)) + ' Retrying…';
      container.replaceChildren(report);
      setTimeout(resolve, 1500);
      return;
    }
    const work = works.find(entry => entry.id === id);
    if (!work) {
      report.textContent = 'Unknown Work. Check dialstudio/studio.json.';
      container.replaceChildren(report);
      return;
    }
    report.remove();
    mountPage(container, base, work);
  }
  await resolve();
}

function mountPage(container: HTMLElement, base: string, work?: StudioWork) {
  const { stage, stageArea, sidebar, content, collapse, expand, playbar } = buildLayout(container);
  if (work) stage.dataset.dialstudioWork = work.id;
  registerPopupStage(stage);

  // The timeline dock in the stage collapses away with the sidebar (theme.css), told at each change and stage load.
  const markStage = () => {
    try {
      stage.contentDocument?.documentElement.toggleAttribute(SIDEBAR_CLOSED_ATTRIBUTE, sidebar.hidden);
    } catch {}
  };
  const setOpen = (open: boolean) => {
    container.dataset.sidebar = open ? 'open' : 'closed';
    sidebar.hidden = !open;
    expand.hidden = open;
    markStage();
  };
  setOpen(true);
  collapse.addEventListener('click', () => setOpen(false));
  expand.addEventListener('click', () => setOpen(true));
  // The play bar's keys, while the page in the stage has a clock (src/playbar/keys.ts).
  let playbarStore: PlaybarStoreType | null = null;
  // The same store for the sidebar's title bar (replay only, #58), told when the stage brings another.
  const playbarListeners = new Set<() => void>();
  const stagePlaybar: PlaybarSource = {
    get: () => playbarStore,
    subscribe(listener) {
      playbarListeners.add(listener);
      return () => playbarListeners.delete(listener);
    },
  };
  const setPlaybarStore = (store: PlaybarStoreType | null) => {
    playbarStore = store;
    playbar.bind(store);
    for (const listener of [...playbarListeners]) listener();
  };
  const keys = createWorkbenchKeys([
    { match: isToggleSidebar, run: () => setOpen(container.dataset.sidebar !== 'open') },
    ...playbarShortcuts(() => playbarStore),
    // Undo and redo of values (Ticket #16), with focus in the sidebar or the stage; a text field keeps its own.
    // Repeats while held, as undo does elsewhere. DialStore here forwards to the stage's store (forward.ts).
    { match: (event) => isUndo(event, isMac), run: () => stageStore()?.undo(), repeat: true },
    { match: (event) => isRedo(event, isMac), run: () => stageStore()?.redo(), repeat: true },
  ]);

  // The sidebar's components and the controls' own shortcuts, bound to the document now in the stage.
  let root: Root | null = null;
  let stopShortcuts: (() => void) | null = null;
  const unbind = () => {
    stopShortcuts?.();
    stopShortcuts = null;
    root?.unmount();
    root = null;
    content.replaceChildren();
  };
  const relayWriter = () => window.dispatchEvent(new Event(SOURCE_WRITER_EVENT));

  // The page's store may not exist yet at `load`: Next.js, for one, loads its client chunks after it. Look again
  // until it does, or until the page leaves; say the page has no Dialstudio only once it has had time to load one.
  let retry: ReturnType<typeof setTimeout> | null = null;
  const stopWaiting = () => {
    if (retry !== null) clearTimeout(retry);
    retry = null;
  };
  stage.addEventListener('load', () => {
    stopWaiting();
    unbind();
    const win = stage.contentWindow;
    // The bridge reloads a failed first read. Do not offer controls whose
    // local changes would disappear when the snapshot arrives.
    if (!win || stage.hasAttribute('data-dialstudio-snapshot')) return;
    markStage();
    keys.attach(win);
    // The page is leaving: drop what is bound to its store before it can reach the next document.
    win.addEventListener('pagehide', () => {
      stopWaiting();
      unbind();
      setPlaybarStore(null);
    });
    bindPlaybar(win);
    followAspect(win, stageArea);
    win.addEventListener(SOURCE_WRITER_EVENT, relayWriter);
    if (!work) keepStageInAddress(win, base);
    const loadedAt = Date.now();
    const bind = () => {
      retry = null;
      if (!bindStage(win)) {
        if (Date.now() - loadedAt >= NOTE_AFTER_MS && !content.hasChildNodes()) {
          const note = content.ownerDocument.createElement('p');
          note.className = 'dialstudio-sidebar-note';
          note.textContent = NO_DIALSTUDIO;
          content.append(note);
        }
        retry = setTimeout(bind, Date.now() - loadedAt < NOTE_AFTER_MS ? 50 : 250);
        return;
      }
      content.replaceChildren();
      relayWriter();
      // The page's own DialRoot draws nothing in the stage, so these are the only shortcut listeners there.
      stopShortcuts = listenForShortcuts(win);
      root = createRoot(content);
      root.render(<WorkbenchSidebar playbar={stagePlaybar} collapse={collapse} />);
    };
    relayWriter();
    bind();
  });

  /** The page's play bar store, now or when the page makes it (a page may load its code after `load`). */
  const bindPlaybar = (win: Window) => {
    const find = () => (win as unknown as Record<symbol, PlaybarStoreType | undefined>)[Symbol.for(PLAYBAR_STORE_KEY)] ?? null;
    const take = () => setPlaybarStore(find());
    take();
    if (playbarStore) return;
    win.addEventListener(PLAYBAR_READY_EVENT, take, { once: true });
    win.addEventListener('pagehide', () => win.removeEventListener(PLAYBAR_READY_EVENT, take), { once: true });
  };

  stage.src = work?.url ?? pagePath(new URLSearchParams(window.location.search).get('page'), base);
}

/** The stage's store, or null while the page in the stage has none yet (the forwarder throws then, forward.ts). */
function stageStore(): typeof DialStore | null {
  try {
    DialStore.getPanels();
    return DialStore;
  } catch {
    return null;
  }
}

/**
 * Size the stage to the aspect the page in it declares on its root element (Ticket #18), now and whenever it changes,
 * until the page leaves. The layout itself is CSS (html.ts), so it holds as the window, the sidebar or the play bar
 * change the room around it.
 */
function followAspect(win: Window, stageArea: HTMLElement): void {
  let root: HTMLElement;
  try {
    root = win.document.documentElement;
  } catch {
    // Another origin: nothing of it can be read, so it declares nothing.
    showAspect(stageArea, null);
    return;
  }
  const read = () => showAspect(stageArea, root.getAttribute(STAGE_ASPECT_ATTRIBUTE));
  read();
  const observer = new MutationObserver(read);
  observer.observe(root, { attributes: true, attributeFilter: [STAGE_ASPECT_ATTRIBUTE] });
  win.addEventListener('pagehide', () => observer.disconnect(), { once: true });
}

function showAspect(stageArea: HTMLElement, declared: string | null): void {
  const ratio = parseStageAspect(declared);
  if (ratio === null || declared === null) {
    // The functions never write one that is not an aspect; the HTML may.
    if (declared !== null) warnOnce(notAnAspect(declared));
    delete stageArea.dataset.aspect;
    stageArea.style.removeProperty(ASPECT_PROPERTY);
  } else {
    stageArea.dataset.aspect = declared.trim();
    stageArea.style.setProperty(ASPECT_PROPERTY, String(ratio));
  }
}

/** Put the stage's page in the address (`?page=`), so a reload of the workbench comes back to it. */
function keepStageInAddress(win: Window, base: string): void {
  let stagePath: string;
  try {
    stagePath = win.location.pathname + win.location.search + win.location.hash;
  } catch {
    // The stage navigated to another origin: nothing of it can be read, and the address keeps the last page.
    return;
  }
  const url = new URL(window.location.href);
  if (stagePath === base) url.searchParams.delete('page');
  else url.searchParams.set('page', stagePath);
  window.history.replaceState(window.history.state, '', url);
}

const container = typeof document !== 'undefined' ? document.getElementById('dialstudio-workbench') : null;
if (container) mountWorkbench(container);
