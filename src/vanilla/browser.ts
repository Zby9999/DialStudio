// The vanilla browser build (`mallestudio/vanilla/browser.js`, global `DialKit`), for sites without a bundler.
// Served by `mallestudio serve`, the page has the dev server's Subject file bridge. Anywhere else (a static host,
// the deployed site: no helper process) it reads the current values from the site's own Subject files, the same
// files the workbench writes (Ticket #20), and draws no panel (src/vanilla/browser-env.ts).
import { isDevDefault } from '../env';
import { installSiteFiles } from '../production/values';

export * from './index';

if (!isDevDefault && typeof document !== 'undefined') {
  // Where the site's dialstudio/ folder is: its root, or what the <script> that loaded this build says.
  const script = document.currentScript;
  const root = script?.getAttribute('data-dialstudio-root') ?? '/';
  installSiteFiles(new URL(root, document.baseURI).href);
}
