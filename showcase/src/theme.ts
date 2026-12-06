// Where the showcase runs: in a workbench's stage (same origin, docs/adr/0004) or opened directly.
// Showcase only: nothing in src/ depends on this.

/** The host document when this page is in a workbench's stage; null when opened directly. */
export function hostDocument(): Document | null {
  try {
    const frame = window.frameElement;
    return frame?.hasAttribute('data-dialstudio-stage') ? frame.ownerDocument : null;
  } catch {
    return null;
  }
}
