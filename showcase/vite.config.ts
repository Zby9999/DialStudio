// The showcase runs on the repository's own build (../dist), never the npm package: `mallestudio`
// and its subpaths resolve to this checkout, and React, Motion and Vite come from the root
// node_modules. Run `npm run build` (or `npm run dev` for a watching build) at the root first.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { dialkit } from '../dist/vite/index.js';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  // Vite's own JSX transform (automatic runtime); no React plugin, so nothing to install here.
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: [
      // The text of the theme, for the Appearance Subject's defaults (src/appearance.ts).
      { find: /^mallestudio\/styles\.css\?raw$/, replacement: dist + 'styles.css?raw' },
      { find: /^mallestudio\/styles\.css$/, replacement: dist + 'styles.css' },
      { find: /^mallestudio$/, replacement: dist + 'index.js' },
    ],
    dedupe: ['react', 'react-dom', 'motion'],
  },
  server: {
    // dialstudio/works stays watched: the plugin hears Subject files changing (an agent's `mallestudio set`) through
    // Vite's watcher; those files are in no module graph, so a change reloads nothing. A rebuilt dist/ is picked up on reload.
    fs: { allow: ['..'] },
  },
  plugins: [dialkit()],
});
