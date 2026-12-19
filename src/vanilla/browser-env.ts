// The vanilla browser build's environment (tsup.config.ts swaps it in for src/env.ts). A site without a bundler has
// no build mode to read, so the page is in development when a dev server serves it (`mallestudio serve` puts its
// Subject file bridge in the page before any script runs) or when it is opened from disk. On any other server (a static host, the
// deployed site) it is production: no panel is drawn and the current values come from the site's files
// (src/vanilla/browser.ts).
import { SUBJECT_FILES_KEY } from '../writer/protocol';

export const isDevDefault = typeof globalThis !== 'undefined' && (
  Symbol.for(SUBJECT_FILES_KEY) in globalThis
  // A page opened from disk (file://) is someone looking at it locally, never a deployed site.
  || (typeof location !== 'undefined' && !/^https?:$/.test(location.protocol))
);
