// What the host page (the workbench's document) and the page in its stage agree on (docs/adr/0004).
//
// - The host page is served at WORKBENCH_PATH under the dev server's base; the page runs in its
//   iframe, the stage, which carries STAGE_ATTRIBUTE.
// - The host page reaches the page's one store directly:
//   `stage.contentWindow[Symbol.for(STORE_KEYS.DialStore)]`, likewise the timeline stores. Each full
//   load of the stage brings new store objects; a hot update keeps them.
// - A page that finds itself in the stage draws no floating panel: its controls are in the sidebar.

export const WORKBENCH_PATH = '__dialstudio';
export const STAGE_ATTRIBUTE = 'data-dialstudio-stage';

/** The `Symbol.for` keys of the page singletons (src/store/shared.ts). Changing one breaks the host page. */
export const STORE_KEYS = {
  DialStore: 'dialkit.v2.DialStore',
  TimelineStore: 'dialkit.v2.TimelineStore',
  TimelineUiStore: 'dialkit.v2.TimelineUiStore',
} as const;

/** The `Symbol.for` key of the page's play bar store (src/playbar/store.ts). Read on its own, not forwarded: a page may have a play bar and no Subject. */
export const PLAYBAR_STORE_KEY = 'dialkit.v2.PlaybarStore';
