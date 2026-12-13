// Focus and click checks that still hold when DialKit renders inside a shadow root, where
// document.activeElement and a document listener's event.target both point at the host.

/** The focused element, looked up from `from`'s own tree and followed down through open shadow roots. */
export function getActiveElement(from?: Node | null): Element | null {
  const root = from?.getRootNode();
  let active = root instanceof ShadowRoot ? root.activeElement : document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

/** Whether the event started inside any of `nodes`, seen through open shadow roots. */
export function eventWithin(event: Event, ...nodes: Array<Node | null | undefined>): boolean {
  const path = event.composedPath();
  return nodes.some(node => node != null && path.includes(node));
}

/** The element the event really started on, rather than the shadow host it was retargeted to. */
export function eventOrigin(event: Event): Element | null {
  const origin = event.composedPath()[0] ?? event.target;
  return origin instanceof Element ? origin : null;
}

const stages = new WeakMap<Document, HTMLIFrameElement>();

/** Only the workbench has a stage. Each load replaces its document and remounts the sidebar. */
export function registerPopupStage(stage: HTMLIFrameElement): () => void {
  const doc = stage.ownerDocument;
  stages.set(doc, stage);
  return () => { if (stages.get(doc) === stage) stages.delete(doc); };
}

/** A press in the stage never bubbles to the sidebar. Capture it without taking it from the page. */
export function onStagePress(outside: () => void): () => void {
  const stage = stages.get(document)?.contentDocument?.defaultView;
  stage?.addEventListener('pointerdown', outside, true);
  return () => stage?.removeEventListener('pointerdown', outside, true);
}

/** Calls `outside` when focus lands outside `nodes`. Focus moving within one shadow root never
 * reaches document, so this also listens on every shadow root enclosing them. */
export function onFocusOutside(nodes: Array<Node | null | undefined>, outside: () => void): () => void {
  const roots = new Set<Document | ShadowRoot>([document]);
  for (const node of nodes) {
    let root = node?.getRootNode();
    while (root instanceof ShadowRoot) {
      roots.add(root);
      root = root.host.getRootNode();
    }
  }
  const focusin = (event: Event) => {
    if (!eventWithin(event, ...nodes)) outside();
  };
  roots.forEach(root => root.addEventListener('focusin', focusin));
  return () => roots.forEach(root => root.removeEventListener('focusin', focusin));
}

/** A picker closes on an outside press in either document or when focus moves to another control. */
export function onPickerOutside(nodes: Node[], outside: () => void): () => void {
  const stopFocus = onFocusOutside(nodes, outside);
  const stopStage = onStagePress(outside);
  const press = (event: PointerEvent) => {
    if (!eventWithin(event, ...nodes)) outside();
  };
  document.addEventListener('pointerdown', press);
  return () => {
    document.removeEventListener('pointerdown', press);
    stopStage();
    stopFocus();
  };
}

/** Where a page-level popup mounts: the trigger's shadow root, so it keeps that root's styles, else body. */
export function getPopupContainer(trigger: Node | null | undefined): HTMLElement | ShadowRoot {
  const root = trigger?.getRootNode();
  return root instanceof ShadowRoot ? root : document.body;
}
