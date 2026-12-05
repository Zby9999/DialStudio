// The workbench in the host page (docs/adr/0004): the stage, an iframe holding the page, and the
// sidebar beside it, which pushes the stage aside instead of covering it. Bundled on its own with
// React (dist/workbench/browser.js), so it needs nothing from the project's bundler; the dev server
// serves it at /__dialstudio (src/vite/index.ts, src/workbench/html.ts).
// First: the store forwarders must be in place before any store code in this bundle runs.
import { bindStage } from './forward';
import { createRoot, type Root } from 'react-dom/client';
import { DialRoot } from '../components/DialRoot';
import { SOURCE_WRITER_EVENT } from '../writer/protocol';
import { createWorkbenchKeys, isToggleSidebar } from './keys';
import { STAGE_ATTRIBUTE } from './protocol';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const TOGGLE_KEYS = isMac ? '⌘\\' : 'Ctrl+\\';
const NO_DIALSTUDIO = '舞台里的页面没有加载 Dialstudio。';

/** A page path under the dev server's base; anything else falls back to the base. */
function pagePath(requested: string | null, base: string): string {
  return requested && requested.startsWith('/') && !requested.startsWith('//') ? requested : base;
}

export function mountWorkbench(container: HTMLElement): void {
  const base = container.dataset.base || '/';
  const doc = container.ownerDocument;

  const stage = doc.createElement('iframe');
  stage.setAttribute(STAGE_ATTRIBUTE, '');
  stage.className = 'dialstudio-stage';
  stage.title = '舞台';
  const stageArea = doc.createElement('main');
  stageArea.className = 'dialstudio-stage-area';
  stageArea.append(stage);

  const sidebar = doc.createElement('aside');
  sidebar.className = 'dialstudio-sidebar';
  sidebar.setAttribute('data-dialstudio-sidebar', '');
  sidebar.setAttribute('aria-label', '侧栏');
  const bar = doc.createElement('div');
  bar.className = 'dialstudio-sidebar-bar';
  const collapse = doc.createElement('button');
  collapse.type = 'button';
  collapse.className = 'dialstudio-sidebar-toggle';
  collapse.setAttribute('aria-label', '收起侧栏');
  collapse.title = `收起侧栏 (${TOGGLE_KEYS})`;
  collapse.textContent = '⟩';
  bar.append(collapse);
  const panels = doc.createElement('div');
  panels.className = 'dialstudio-sidebar-panels';
  sidebar.append(bar, panels);

  const expand = doc.createElement('button');
  expand.type = 'button';
  expand.className = 'dialstudio-sidebar-expand';
  expand.setAttribute('aria-label', '展开侧栏');
  expand.title = `展开侧栏 (${TOGGLE_KEYS})`;
  expand.textContent = '⟨';

  container.classList.add('dialstudio-workbench');
  container.append(stageArea, sidebar, expand);

  const setOpen = (open: boolean) => {
    container.dataset.sidebar = open ? 'open' : 'closed';
    sidebar.hidden = !open;
    expand.hidden = open;
  };
  const toggle = () => setOpen(container.dataset.sidebar !== 'open');
  setOpen(true);
  collapse.addEventListener('click', () => setOpen(false));
  expand.addEventListener('click', () => setOpen(true));

  const keys = createWorkbenchKeys([{ label: '收起或展开侧栏', match: isToggleSidebar, run: toggle }]);

  // The sidebar's components, bound to the store of the document now in the stage.
  let root: Root | null = null;
  const unmount = () => {
    root?.unmount();
    root = null;
    panels.replaceChildren();
  };
  const relayWriter = () => window.dispatchEvent(new Event(SOURCE_WRITER_EVENT));

  stage.addEventListener('load', () => {
    unmount();
    const win = stage.contentWindow;
    if (!win) return;
    keys.attach(win);
    // The page is leaving: drop controls bound to its store before they can reach the next document.
    win.addEventListener('pagehide', unmount);
    win.addEventListener(SOURCE_WRITER_EVENT, relayWriter);
    relayWriter();
    // Keep the stage's page in the address, so a reload of the workbench comes back to it.
    try {
      const at = win.location.pathname + win.location.search + win.location.hash;
      const url = new URL(window.location.href);
      if (at === base) url.searchParams.delete('page');
      else url.searchParams.set('page', at);
      window.history.replaceState(window.history.state, '', url);
    } catch {}
    if (!bindStage(win)) {
      const note = doc.createElement('p');
      note.className = 'dialstudio-sidebar-note';
      note.textContent = NO_DIALSTUDIO;
      panels.append(note);
      return;
    }
    root = createRoot(panels);
    root.render(<DialRoot mode="inline" theme="system" productionEnabled />);
  });

  stage.src = pagePath(new URLSearchParams(window.location.search).get('page'), base);
}

const container = typeof document !== 'undefined' ? document.getElementById('dialstudio-workbench') : null;
if (container) mountWorkbench(container);
