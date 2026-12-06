// What the host page (the workbench's document) and the page in its stage agree on (docs/adr/0004).
//
// - The host page is served at WORKBENCH_PATH under the dev server's base; the page runs in its
//   iframe, the stage, which carries STAGE_ATTRIBUTE.
// - The host page reaches the page's one store directly:
//   `stage.contentWindow[Symbol.for(STORE_KEYS.DialStore)]`, likewise the timeline stores. Each full
//   load of the stage brings new store objects; a hot update keeps them.
// - A page that finds itself in the stage draws no floating panel: its controls are in the sidebar.
// - A page with a fixed aspect says so with STAGE_ASPECT_ATTRIBUTE on its root element (src/workbench/aspect.ts);
//   the host page reads it at each load of the stage and follows changes to it.

export const WORKBENCH_PATH = '__dialstudio';
export const STAGE_ATTRIBUTE = 'data-dialstudio-stage';
/** On the page's `<html>`: the stage's aspect, width:height (`3:4`), Ticket #18. */
export const STAGE_ASPECT_ATTRIBUTE = 'data-dialstudio-aspect';
/** On the stage page's `<html>`, set by the host page while the sidebar is collapsed: the timeline dock hides with it. */
export const SIDEBAR_CLOSED_ATTRIBUTE = 'data-dialstudio-sidebar-closed';

/** The `Symbol.for` keys of the page singletons (src/store/shared.ts). Changing one breaks the host page. */
export const STORE_KEYS = {
  DialStore: 'dialkit.v2.DialStore',
  TimelineStore: 'dialkit.v2.TimelineStore',
  TimelineUiStore: 'dialkit.v2.TimelineUiStore',
} as const;

/** The `Symbol.for` key of the page's play bar store (src/playbar/store.ts). Read on its own, not forwarded: a page may have a play bar and no Subject. */
export const PLAYBAR_STORE_KEY = 'dialkit.v2.PlaybarStore';
