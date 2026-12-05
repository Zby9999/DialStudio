// Keyboard in the workbench (docs/adr/0004). Workbench shortcuts are heard in both documents, so
// they work wherever focus is: the host page and, after each full load, the page in the stage. They
// are taken before the page sees them, keyup included. A key pressed in the host page that nothing
// there claims (no shortcut, no focused control) is passed on to the page, as an untrusted event
// that triggers no browser default.

export interface WorkbenchShortcut {
  match(event: KeyboardEvent): boolean;
  run(): void;
  /** Run again on each key repeat while held (stepping frames); otherwise once per press. */
  repeat?: boolean;
}

// Elements that use keys themselves: a key pressed on one belongs to it.
export const INTERACTIVE = 'input, textarea, select, button, a[href], [contenteditable]:not([contenteditable="false"]), [role="slider"], [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], [role="textbox"], [role="spinbutton"], [role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [role="tab"]';

export function createWorkbenchKeys(shortcuts: WorkbenchShortcut[]) {
  // Physical keys whose keydown a shortcut took: their keyup is the workbench's too.
  const claimed = new Set<string>();
  const take = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  // Capture phase on `window`, the first listener any key event meets in its document.
  const claim = (event: KeyboardEvent) => {
    if (event.type === 'keyup') {
      if (claimed.delete(event.code)) take(event);
      return;
    }
    const shortcut = shortcuts.find((s) => s.match(event));
    if (!shortcut) return;
    take(event);
    claimed.add(event.code);
    if (!event.repeat || shortcut.repeat) shortcut.run();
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
    // The stage's own constructor: an event from the host's realm would be foreign to the page.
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

  window.addEventListener('keydown', claim, true);
  window.addEventListener('keyup', claim, true);
  // Bubble phase: the sidebar's own handlers have had their turn.
  window.addEventListener('keydown', forward);
  window.addEventListener('keyup', forward);

  return {
    /** Listen in the document now in the stage. Call after each full load. */
    attach(win: Window) {
      stage = win;
      claimed.clear();
      win.addEventListener('keydown', claim, true);
      win.addEventListener('keyup', claim, true);
    },
    /** Stop listening in this document. */
    stop() {
      window.removeEventListener('keydown', claim, true);
      window.removeEventListener('keyup', claim, true);
      window.removeEventListener('keydown', forward);
      window.removeEventListener('keyup', forward);
    },
  };
}

/** Cmd+\ on macOS, Ctrl+\ elsewhere. */
export function isToggleSidebar(event: KeyboardEvent): boolean {
  return (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.code === 'Backslash';
}

// Elements where text is typed: Cmd+Z there is the field's own undo (Ticket #16).
const TEXT_ENTRY = 'textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="spinbutton"], input:not([type]), input[type="text"], input[type="search"], input[type="url"], input[type="email"], input[type="tel"], input[type="password"], input[type="number"]';

/** Whether a key event's target is inside `selector`. Works for events from another document (the stage). */
export function targetWithin(event: KeyboardEvent, selector: string): boolean {
  // Duck-typed: an element of the stage's document is not an `Element` of this one.
  const target = event.target as { closest?: (selector: string) => unknown } | null;
  return typeof target?.closest === 'function' && Boolean(target.closest(selector));
}

/** Whether a key event is aimed at a field where text is typed. */
export function inTextEntry(event: KeyboardEvent): boolean {
  return targetWithin(event, TEXT_ENTRY);
}

/** Cmd+Z on macOS, Ctrl+Z elsewhere; not in a text field. */
export function isUndo(event: KeyboardEvent, mac: boolean): boolean {
  return (mac ? event.metaKey : event.ctrlKey) && !event.altKey && !event.shiftKey && event.code === 'KeyZ' && !inTextEntry(event);
}

/** Cmd+Shift+Z on macOS, Ctrl+Shift+Z (and Ctrl+Y) elsewhere; not in a text field. */
export function isRedo(event: KeyboardEvent, mac: boolean): boolean {
  if (event.altKey || inTextEntry(event)) return false;
  if (mac) return event.metaKey && event.shiftKey && event.code === 'KeyZ';
  return event.ctrlKey && ((event.shiftKey && event.code === 'KeyZ') || (!event.shiftKey && event.code === 'KeyY'));
}
