// The interface font, Chakra Petch (theme.css, `--dial-font-ui`), in the three weights the theme uses.
//
// For now it comes from Google Fonts at run time, as on the visual line: the workbench's host page has the link in
// its HTML (src/workbench/html.ts), and in a React page the first DialRoot or DialTimeline to mount adds it once
// (src/load-ui-font.ts). Vanilla adds nothing: plain HTML must run offline (scripts/copy-styles.mjs drops remote
// imports from its stylesheet too), so there labels fall back to system-ui. Temporary: Chakra Petch is under the
// SIL Open Font License, so its woff2 files can later be bundled with the package and nothing fetched from a third
// party. No DOM here: the dev server's side imports it too.

export const UI_FONT_HREF = 'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;500;600&display=swap';

/** Marks the font's link, in the host page's HTML and wherever loadUiFont adds it, so it is added once. */
export const UI_FONT_ATTRIBUTE = 'data-dialstudio-font';
