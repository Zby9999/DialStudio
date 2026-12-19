// Whether a vanilla panel or timeline dock draws when `productionEnabled` is not given. Plain JavaScript has no
// build mode to go by, so it draws; the browser build swaps this module (tsup.config.ts) for one that does not
// on a deployed site (src/vanilla/browser-env.ts). A production bundle uses mallestudio/vanilla's production entry.
export const drawsByDefault = true;
