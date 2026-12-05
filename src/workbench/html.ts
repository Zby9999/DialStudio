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

const LAYOUT = `
html, body { margin: 0; height: 100%; overflow: hidden; background: #111; }
.dialstudio-workbench { position: fixed; inset: 0; display: flex; }
.dialstudio-stage-area { flex: 1 1 auto; min-width: 0; height: 100%; position: relative; display: flex; flex-direction: column; background: #fff; }
.dialstudio-stage { display: block; flex: 1 1 auto; min-height: 0; width: 100%; border: 0; }
.dialstudio-stage-area > .dialstudio-playbar { flex: 0 0 auto; }
/* The sidebar has the panel's background (--dial-glass-bg: slate900, slate50 in light), so the panel sits on its own
   colour. The palette comes from styles.css, which sets it on .dialstudio-workbench as well as .dialkit-root. */
.dialstudio-sidebar { flex: 0 0 296px; width: 296px; height: 100%; box-sizing: border-box; overflow-y: auto; overscroll-behavior: contain; background: var(--dial-slate-900); border-left: 1px solid rgba(255,255,255,0.08); color: rgba(255,255,255,0.85); font: 12px/1.4 system-ui, sans-serif; }
.dialstudio-sidebar[hidden] { display: none; }
.dialstudio-sidebar-header { display: flex; justify-content: flex-start; padding: 6px 8px 0; }
.dialstudio-sidebar-content { padding: 0 8px 8px; }
.dialstudio-sidebar-body { display: flex; align-items: flex-start; gap: 6px; }
.dialstudio-sidebar-panel { flex: 1 1 auto; min-width: 0; }
.dialstudio-subjects { flex: 0 0 auto; display: flex; flex-direction: column; gap: 4px; padding-top: 4px; }
.dialstudio-subject { min-width: 28px; height: 28px; padding: 0 4px; border: 1px solid var(--dial-border); border-radius: var(--dial-radius); background: var(--dial-surface); color: var(--dial-text-secondary); font: var(--dial-font-size-small)/26px var(--dial-font-ui); white-space: nowrap; cursor: pointer; }
.dialstudio-subject:hover { background: var(--dial-surface-hover); color: var(--dial-text-primary); }
.dialstudio-subject[aria-pressed="true"] { background: var(--dial-surface-active); border-color: var(--dial-border-hover); color: var(--dial-text-focus); }
.dialstudio-subject:focus-visible { outline: 1px solid var(--dial-focus-ring); outline-offset: 1px; }
.dialstudio-sidebar-note { margin: 8px 4px; color: rgba(255,255,255,0.6); }
.dialstudio-sidebar-toggle, .dialstudio-sidebar-expand { width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: rgba(255,255,255,0.06); color: rgba(255,255,255,0.7); font: 14px/24px system-ui, sans-serif; cursor: pointer; }
.dialstudio-sidebar-toggle:hover, .dialstudio-sidebar-expand:hover { background: rgba(255,255,255,0.14); color: #fff; }
.dialstudio-sidebar-expand { position: fixed; top: 8px; right: 8px; z-index: 1; background: rgba(22,22,22,0.85); box-shadow: 0 1px 4px rgba(0,0,0,0.3); }
.dialstudio-sidebar-expand[hidden] { display: none; }
@media (prefers-color-scheme: light) {
  html, body { background: #eee; }
  .dialstudio-sidebar { background: var(--dial-slate-50); border-left-color: rgba(0,0,0,0.08); color: rgba(0,0,0,0.8); }
  .dialstudio-sidebar-note { color: rgba(0,0,0,0.55); }
  .dialstudio-sidebar-toggle { background: rgba(0,0,0,0.05); color: rgba(0,0,0,0.6); }
  .dialstudio-sidebar-toggle:hover { background: rgba(0,0,0,0.1); color: #000; }
}
`;

function attr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** The host page. `base` is the dev server's base path, ending in `/`. */
export function workbenchHtml(base: string): string {
  const dir = `${base}${WORKBENCH_PATH}/`;
  return `<!doctype html>
<html lang="zh-CN">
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
