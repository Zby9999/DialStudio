// The host page the dev server returns at <base>__dialstudio. It loads the workbench bundle and the
// control styles from beside it; the page itself goes in the stage. Shared by every way of serving it.
import { WORKBENCH_PATH } from './protocol';
import { UI_FONT_ATTRIBUTE, UI_FONT_HREF } from '../ui-font';

export const WORKBENCH_SCRIPT = 'browser.js';
export const WORKBENCH_STYLES = 'styles.css';
/** The host page's files under WORKBENCH_PATH: served name → [path in this package's dist/, content type]. */
export const WORKBENCH_FILES: Readonly<Record<string, readonly [file: string, type: string]>> = {
  [WORKBENCH_SCRIPT]: ['workbench/browser.js', 'text/javascript'],
  [`${WORKBENCH_SCRIPT}.map`]: ['workbench/browser.js.map', 'application/json'],
  [WORKBENCH_STYLES]: ['styles.css', 'text/css'],
};

// Sizes and colours come from the design variables in theme.css (`.dialstudio-host`, `.dialkit-root`, the palette on
// `.dialstudio-workbench`), so they can be tuned like the rest of the look (#50). The expand button keeps its own dark
// chip in either theme.
const LAYOUT = `
html, body { margin: 0; height: 100%; overflow: hidden; background: var(--dialstudio-surround); }
.dialstudio-workbench { position: fixed; inset: 0; display: flex; }
.dialstudio-stage-area { flex: 1 1 auto; min-width: 0; height: 100%; position: relative; display: flex; flex-direction: column; background: var(--dialstudio-stage-bg); }
.dialstudio-stage-frame { flex: 1 1 auto; min-height: 0; display: flex; align-items: center; justify-content: center; container-type: size; }
.dialstudio-stage { display: block; flex: none; width: 100%; height: 100%; border: 0; }
/* A page with a fixed aspect (Ticket #18): the stage is the largest box of that aspect that fits the frame, centred.
   The surround colour fills the rest of the stage area; --dialstudio-stage-bg moves onto the iframe. */
.dialstudio-stage-area[data-aspect] { background: var(--dialstudio-surround); }
.dialstudio-stage-area[data-aspect] .dialstudio-stage { width: min(100cqw, 100cqh * var(--dialstudio-stage-aspect)); height: min(100cqh, 100cqw / var(--dialstudio-stage-aspect)); background: var(--dialstudio-stage-bg); }
.dialstudio-stage-area > .dialstudio-playbar { flex: 0 0 auto; }
/* The sidebar has the panel's background (--dial-glass-bg: slate900, slate50 in light), so the panel sits on its own
   colour. The palette comes from styles.css, which sets it on .dialstudio-workbench as well as .dialkit-root. */
.dialstudio-sidebar { flex: 0 0 var(--dialstudio-sidebar-width); width: var(--dialstudio-sidebar-width); height: 100%; box-sizing: border-box; overflow-y: auto; overscroll-behavior: contain; background: var(--dial-slate-900); border-left: 1px solid var(--dialstudio-sidebar-border); color: var(--dialstudio-sidebar-text); font: 12px/1.4 system-ui, sans-serif; }
.dialstudio-host[data-theme="light"] .dialstudio-sidebar { background: var(--dial-slate-50); }
.dialstudio-sidebar[hidden] { display: none; }
.dialstudio-sidebar-header { display: flex; justify-content: flex-start; padding: 6px 8px 0; }
.dialstudio-sidebar-content { padding: 0 8px 8px; }
.dialstudio-sidebar-body { display: flex; align-items: flex-start; gap: 6px; }
.dialstudio-sidebar-panel { flex: 1 1 auto; min-width: 0; }
.dialstudio-subjects { flex: 0 0 auto; display: flex; flex-direction: column; gap: 4px; padding-top: 4px; }
.dialstudio-subject { min-width: var(--dial-subject-size); height: var(--dial-subject-size); padding: 0 4px; border: 1px solid var(--dial-border); border-radius: var(--dial-radius); background: var(--dial-surface); color: var(--dial-text-secondary); font: var(--dial-font-size-small) var(--dial-font-ui); line-height: calc(var(--dial-subject-size) - 2px); white-space: nowrap; cursor: pointer; }
.dialstudio-subject:hover { background: var(--dial-surface-hover); color: var(--dial-text-primary); }
.dialstudio-subject[aria-pressed="true"] { background: var(--dial-surface-active); border-color: var(--dial-border-hover); color: var(--dial-text-focus); }
.dialstudio-subject:focus-visible { outline: 1px solid var(--dial-focus-ring); outline-offset: 1px; }
.dialstudio-archived-entry { margin-top: 4px; }
.dialstudio-archived-entry[aria-expanded="true"] { background: var(--dial-surface-active); color: var(--dial-text-focus); }
.dialstudio-archived-subject { border-style: dashed; color: var(--dial-text-label); }
.dialstudio-sidebar-note { margin: 8px 4px; color: var(--dialstudio-note-text); }
.dialstudio-sidebar-toggle, .dialstudio-sidebar-expand { width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; font: 14px/24px system-ui, sans-serif; cursor: pointer; }
.dialstudio-sidebar-toggle { background: var(--dialstudio-toggle-bg); color: var(--dialstudio-toggle-text); }
.dialstudio-sidebar-toggle:hover { background: var(--dialstudio-toggle-hover-bg); color: var(--dialstudio-toggle-hover-text); }
.dialstudio-sidebar-expand { position: fixed; top: 8px; right: 8px; z-index: 1; background: rgba(22,22,22,0.85); color: rgba(255,255,255,0.7); box-shadow: 0 1px 4px rgba(0,0,0,0.3); }
.dialstudio-sidebar-expand:hover { background: rgba(255,255,255,0.14); color: #fff; }
.dialstudio-sidebar-expand[hidden] { display: none; }
@media (prefers-color-scheme: light) {
  .dialstudio-host:not([data-theme="dark"]) .dialstudio-sidebar { background: var(--dial-slate-50); }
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
<link rel="stylesheet" href="${attr(UI_FONT_HREF)}" ${UI_FONT_ATTRIBUTE}>
<link rel="stylesheet" href="${attr(dir + WORKBENCH_STYLES)}">
<style>${LAYOUT}</style>
<script type="module" src="${attr(dir + WORKBENCH_SCRIPT)}"></script>
</head>
<body>
<div id="dialstudio-workbench" data-base="${attr(base)}"></div>
</body>
</html>
`;
}
