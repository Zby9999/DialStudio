// Keyboard in the workbench (docs/adr/0004). Workbench shortcuts are heard in both documents, so
// they work wherever focus is: the host page and, after each full load, the page in the stage. In
// the stage they are taken before the page sees them. A key pressed in the host page that nothing
// there claims (no shortcut, no focused control) is passed on to the page, as an untrusted event
// that triggers no browser default.

export interface WorkbenchShortcut {
  /** What the shortcut does, for its title. */
  label: string;
  match(event: KeyboardEvent): boolean;
  run(): void;
}

// Elements that use keys themselves: a key pressed on one belongs to it.
const INTERACTIVE = 'input, textarea, select, button, a[href], [contenteditable]:not([contenteditable="false"]), [role="slider"], [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], [role="textbox"], [role="spinbutton"], [role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [role="tab"]';

export function createWorkbenchKeys(shortcuts: WorkbenchShortcut[]) {
  const claim = (event: KeyboardEvent): boolean => {
    if (event.type !== 'keydown') return false;
    const shortcut = shortcuts.find((s) => s.match(event));
    if (!shortcut) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) shortcut.run();
    return true;
  };

  let stage: Window | null = null;
  const forward = (event: KeyboardEvent) => {
    if (!stage || event.defaultPrevented || !event.isTrusted) return;
    const target = event.target;
    if (target instanceof Element && target.closest(INTERACTIVE)) return;
    let doc: Document;
    try {
      doc = stage.document;
    } catch {
      return;
    }
    const StageKeyboardEvent = (stage as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent;
    const copy = new StageKeyboardEvent(event.type, {
      key: event.key,
      code: event.code,
      location: event.location,
      repeat: event.repeat,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      bubbles: true,
      cancelable: true,
      composed: true,
    });
    (doc.activeElement ?? doc.body ?? doc.documentElement).dispatchEvent(copy);
  };

  const onHostKey = (event: KeyboardEvent) => { claim(event); };
  window.addEventListener('keydown', onHostKey, true);
  // Bubble phase: the sidebar's own handlers have had their turn.
  window.addEventListener('keydown', forward);
  window.addEventListener('keyup', forward);

  return {
    /** Listen in the document now in the stage. Call after each full load. */
    attach(win: Window) {
      stage = win;
      win.addEventListener('keydown', (event) => { claim(event); }, true);
    },
    destroy() {
      window.removeEventListener('keydown', onHostKey, true);
      window.removeEventListener('keydown', forward);
      window.removeEventListener('keyup', forward);
      stage = null;
    },
  };
}

/** Cmd+\ on macOS, Ctrl+\ elsewhere. */
export function isToggleSidebar(event: KeyboardEvent): boolean {
  return (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.code === 'Backslash';
}
