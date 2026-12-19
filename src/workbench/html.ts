// The host page the dev server returns at <base>__dialstudio. It loads the workbench bundle and the
// control styles from beside it; the page itself goes in the stage. Shared by every way of serving it.
import { variantsStyles } from './variants-styles';
import { WORKBENCH_PATH } from './protocol';

export const WORKBENCH_SCRIPT = 'browser.js';
export const WORKBENCH_STYLES = 'styles.css';
/** The host page's files under WORKBENCH_PATH: served name → [path in this package's dist/, content type]. */
export const WORKBENCH_FILES: Readonly<Record<string, readonly [file: string, type: string]>> = {
  [WORKBENCH_SCRIPT]: ['workbench/browser.js', 'text/javascript'],
  [`${WORKBENCH_SCRIPT}.map`]: ['workbench/browser.js.map', 'application/json'],
  [WORKBENCH_STYLES]: ['styles.css', 'text/css'],
};

// Sizes and colours come from the design variables in theme.css (`.dialstudio-host`, `.dialkit-root`, the palette on
// `.dialstudio-workbench`), so they can be tuned like the rest of the look (#50).
const LAYOUT = `
html, body { margin: 0; height: 100%; overflow: hidden; background: var(--dialstudio-surround); }
.dialstudio-workbench { position: fixed; inset: 0; display: flex; }
.dialstudio-stage-area { flex: 1 1 auto; min-width: 0; height: 100%; position: relative; display: flex; flex-direction: column; background: var(--dialstudio-stage-bg); }
.dialstudio-stage-frame { flex: 1 1 auto; min-height: 0; display: flex; align-items: center; justify-content: center; container-type: size; }
:is(.dialstudio-stage, [data-dialstudio-peek]) { display: block; flex: none; width: 100%; height: 100%; border: 0; }
/* A page with a fixed aspect (Ticket #18): the stage is the largest box of that aspect that fits the frame, centred.
   The surround colour fills the rest of the stage area; --dialstudio-stage-bg moves onto the iframe. */
.dialstudio-stage-area[data-aspect] { background: var(--dialstudio-surround); }
.dialstudio-stage-area[data-aspect] :is(.dialstudio-stage, [data-dialstudio-peek]) {
  --fit-width: min(100cqw, 100cqh * var(--dialstudio-stage-aspect));
  --fit-height: min(100cqh, 100cqw / var(--dialstudio-stage-aspect));
  width: var(--fit-width);
  height: var(--fit-height);
  /* Composite the page with its background before blending fractional device
     pixels against the surround. Keep the artwork at its native scale. */
  transform: translateZ(0);
  background: var(--dialstudio-stage-bg);
}
/* Match the document's whole CSS pixel viewport. At fractional display scales,
   align the origin to a device pixel so opposite edges round consistently. */
@supports (width: round(1px, 1px)) {
  .dialstudio-stage-area[data-aspect] :is(.dialstudio-stage, [data-dialstudio-peek]) {
    --stage-width: round(var(--fit-width), 1px);
    --stage-height: round(var(--fit-height), 1px);
    width: var(--stage-width);
    height: var(--stage-height);
  }
  .dialstudio-stage-area[data-aspect][data-fractional] :is(.dialstudio-stage, [data-dialstudio-peek]) {
    position: absolute;
    left: round((100cqw - var(--stage-width)) / 2, var(--device-pixel));
    top: round((100cqh - var(--stage-height)) / 2, var(--device-pixel));
  }
}
.dialstudio-stage-area > .dialstudio-playbar { flex: 0 0 auto; }
/* The sidebar has the panel's background (--dial-glass-bg: slate900), so the panel sits on its own
   colour. The palette comes from styles.css, which sets it on .dialstudio-workbench as well as .dialkit-root. */
/* The title bar's backdrop reaches 12px past the panel on each side (theme.css) and would scroll the sidebar sideways: overflow-x hidden. */
.dialstudio-sidebar { flex: 0 0 auto; width: auto; min-width: var(--dialstudio-sidebar-width); height: 100%; box-sizing: border-box; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; background: var(--dial-slate-900); border-left: 1px solid var(--dialstudio-sidebar-border); color: var(--dialstudio-sidebar-text); font: 12px/1.4 'Chakra Petch', system-ui, sans-serif; }
.dialstudio-sidebar[hidden] { display: none; }
.dialstudio-sidebar { position: relative; }
/* The collapse button lives in the panel's title bar (Sidebar.tsx); it is back here, top right, only while the
   sidebar has no panel (no Dialstudio on the page yet, or every Subject archived). */
.dialstudio-sidebar-header { display: flex; justify-content: flex-end; padding: 8px 8px 0; }
.dialstudio-sidebar-header:empty { display: none; }
/* The sidebar grows from the right edge when the initials arrive. Its
   contents keep the document's reading order. The fallback collapse button
   sits where the title bar will put it, outside the panel's flow. */
@media (min-width: 621px) {
  .dialstudio-sidebar { direction: rtl; }
  .dialstudio-sidebar > * { direction: ltr; }
}
.dialstudio-sidebar-header { position: absolute; top: 0; right: 0; z-index: 5; }
.dialstudio-sidebar-content:empty { padding: 0; }
.dialstudio-sidebar-content:has(.dialstudio-sidebar-note) { padding-top: 34px; }
/* The standalone writer connects asynchronously. Leave Save its square
   and the toolbar gap until the connection resolves. */
.dialstudio-sidebar[data-writer] [data-action="copy"]:first-child {
  margin-left: calc(var(--dial-row-height) + 4px);
}
.dialstudio-sidebar-content { padding: 0 8px 8px; }
.dialstudio-collapse-slot { display: contents; }
/* The title bar's tools are square; the collapse button goes to the right end. */
.dialstudio-sidebar .dialkit-panel-toolbar .dialstudio-sidebar-toggle { margin-left: auto; }
.dialstudio-sidebar-body { display: flex; align-items: flex-start; gap: 8px; }
/* One grid for the title bar: 8px from the sidebar's edges, from the initials to the panel, and under the tools;
   4px between buttons (the initials, and the tools). The first Section's header sits right under the line, as every
   later one sits right under its own. */
.dialstudio-sidebar .dialkit-panel-inner:not([data-collapsed="true"]) > .dialkit-folder-root > .dialkit-panel-header { padding-top: 8px; padding-bottom: 2px; margin-bottom: 0; }
.dialstudio-sidebar .dialkit-panel-toolbar { gap: 4px; }
/* --dialstudio-sidebar-width is the sidebar without the initials: the panel keeps it (less the sidebar's 1px border and
   8px sides), and the initials, when there are any, widen the sidebar by their own width and the gap. */
.dialstudio-sidebar-panel { flex: 0 0 auto; width: calc(var(--dialstudio-sidebar-width) - 17px); min-width: 0; }
/* The initials stay in view while the Sections scroll, above the title bar's backdrop that reaches into the gutter. */
.dialstudio-subjects { flex: 0 0 auto; position: sticky; top: 0; z-index: 4; }
.dialstudio-subjects-list, .dialstudio-subjects-sizer { display: grid; gap: 4px; padding-top: 8px; }
.dialstudio-subjects-sizer { visibility: hidden; }
.dialstudio-subjects-list { position: absolute; top: 0; right: 0; }
.dialstudio-subject { box-sizing: border-box; min-width: var(--dial-subject-size); height: var(--dial-subject-size); padding: 0 4px; border: 1px solid var(--dial-border); border-radius: var(--dial-radius); background: var(--dial-surface); color: var(--dial-text-secondary); font: var(--dial-font-size-small) var(--dial-font-ui); line-height: calc(var(--dial-subject-size) - 2px); white-space: nowrap; cursor: pointer; }
.dialstudio-subject:hover { background: var(--dial-surface-hover); color: var(--dial-text-primary); }
.dialstudio-subject[aria-pressed="true"] { background: var(--dial-surface-active); border-color: var(--dial-border-hover); color: var(--dial-text-focus); }
.dialstudio-subject:focus-visible { outline: 1px solid var(--dial-focus-ring); outline-offset: 1px; }
/* Hovering the column opens its buttons to the left, over the stage, to their full names, every button as wide as the
   longest (a grid), their right edges on the initials'. The list is fixed meanwhile, so the sidebar's overflow does not
   cut it (Sidebar.tsx places it), and the unseen initials keep the column's width, so the panel stays put. */
.dialstudio-subject-name { display: none; }
@media (min-width: 621px) {
  .dialstudio-subjects:hover > .dialstudio-subjects-list { position: fixed; top: var(--dialstudio-names-top, 0); right: var(--dialstudio-names-right, 0); animation: dialstudio-names-open 0.18s cubic-bezier(0.25, 1, 0.5, 1); }
  .dialstudio-subjects:hover > .dialstudio-subjects-list > .dialstudio-subject { padding: 0 10px; text-align: left; box-shadow: var(--dial-shadow-dropdown); }
  .dialstudio-subjects:hover .dialstudio-subject-initials { display: none; }
  .dialstudio-subjects:hover .dialstudio-subject-name { display: inline; }
}
@keyframes dialstudio-names-open { from { clip-path: inset(0 0 0 calc(100% - var(--dialstudio-names-from, 100%))); } to { clip-path: inset(0 -16px -16px -16px); } }
@media (prefers-reduced-motion: reduce) { .dialstudio-subjects:hover > .dialstudio-subjects-list { animation: none; } }
.dialstudio-sidebar-note { margin: 8px 4px; color: var(--dialstudio-note-text); }
.dialstudio-sidebar-toggle, .dialstudio-sidebar-expand { display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; cursor: pointer; }
.dialstudio-sidebar-toggle { flex: none; box-sizing: border-box; width: var(--dial-row-height, 24px); height: var(--dial-row-height, 24px); border-radius: var(--dial-radius, 6px); }
.dialstudio-sidebar-toggle svg, .dialstudio-sidebar-expand svg { width: 16px; height: 16px; }
.dialstudio-sidebar-toggle:focus-visible { outline: 1px solid var(--dial-focus-ring); outline-offset: 1px; }
/* The title bar's line already separates it from the first Section, so that Section draws no second line. */
.dialstudio-sidebar .dialkit-folder-root > .dialkit-folder-content > .dialkit-folder-inner > .dialkit-folder:first-child { border-top: 0; margin-top: 0; }
.dialstudio-sidebar-toggle { background: var(--dialstudio-toggle-bg); color: var(--dialstudio-toggle-text); }
.dialstudio-sidebar-toggle:hover { background: var(--dialstudio-toggle-hover-bg); color: var(--dialstudio-toggle-hover-text); }
/* Where the collapse button was, the same size, in solid Slate. */
.dialstudio-sidebar-expand { right: 8px; }
.dialstudio-capture {
  position: fixed; top: 0; left: 0; opacity: 0; z-index: -1; border: none; pointer-events: none;
}
.dialstudio-workbench[data-sidebar="closed"] :is(.dialstudio-variants, .dialstudio-playbar) { display: none; }
.dialstudio-stage-area > .dialstudio-view-tools {
  display: flex; position: absolute; top: 8px; left: 8px; gap: 8px; z-index: 1; pointer-events: none;
}
.dialstudio-stage-frame { position: relative; }
.dialstudio-capture[data-dialstudio-peek] {
  /* Auto insets use the frame's flex centring. Translating a rounded iframe can blur fine edges. */
  z-index: 1; position: absolute; inset: auto; opacity: 1; background: var(--dialstudio-stage-bg);
}
.dialstudio-view-tools > * {
  box-sizing: border-box; display: flex; align-items: center; justify-content: center;
  height: var(--dial-row-height); gap: 6px; padding: 0 8px;
  border: 0; border-radius: var(--dial-radius); background: var(--dial-slate-800); color: var(--dial-slate-100);
  font: var(--dial-font-size-label) var(--dial-font-ui); box-shadow: var(--dial-shadow-collapsed);
}
.dialstudio-view-tools button { pointer-events: auto; cursor: pointer; width: var(--dial-row-height); padding: 0; }
.dialstudio-view-tools button:hover { background: var(--dial-slate-700); color: var(--dial-slate-50); }
.dialstudio-view-tools button:focus-visible { outline: 1px solid var(--dial-focus-ring); outline-offset: 2px; }
.dialstudio-view-tools .dialkit-icon { width: 16px; height: 16px; }
.dialkit-root.dialstudio-sidebar-expand { position: fixed; top: 8px; z-index: 1; box-sizing: border-box; width: var(--dial-row-height, 26px); height: var(--dial-row-height, 26px); border-radius: var(--dial-radius, 2px); background: var(--dial-slate-800); color: var(--dial-slate-100); }
.dialstudio-sidebar-expand:hover { background: var(--dial-slate-700); color: var(--dial-slate-50); }
.dialstudio-sidebar-expand:focus-visible { outline: 1px solid var(--dial-slate-400); outline-offset: 1px; }
.dialstudio-sidebar-expand[hidden] { display: none; }
/* Leave enough room for the stage and its controls when the sidebar would squeeze them out. */
@media (max-width: 620px) {
  .dialstudio-workbench { flex-direction: column; }
  .dialstudio-stage-area { flex: 1; min-height: 0; }
  .dialstudio-sidebar {
    height: 40%; min-width: 0;
    border-left: 0; border-top: 1px solid var(--dialstudio-sidebar-border);
  }
  .dialstudio-sidebar-panel { flex: 1; }
}
`;

function attr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** The host page. `base` is the dev server's base path, ending in `/`. */
export function workbenchHtml(base: string): string {
  const dir = `${base}${WORKBENCH_PATH}/`;
  return `<!doctype html>
<html lang="zh-CN" class="dialstudio-host">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dialstudio</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="${attr(dir + WORKBENCH_STYLES)}">
<style>${LAYOUT}${variantsStyles}</style>
<!-- Start decoding the workbench faces before the asynchronous Studio manifest
     and stage decide which weights are visible. -->
<script>for (const face of document.fonts) face.load()</script>
<script type="module" src="${attr(dir + WORKBENCH_SCRIPT)}"></script>
</head>
<body>
<div id="dialstudio-workbench" data-base="${attr(base)}"></div>
</body>
</html>
`;
}
