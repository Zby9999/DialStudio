// The showcase runs on the repository's own build (../dist), never the npm package: `dialstudio`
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
      { find: /^dialstudio\/styles\.css$/, replacement: dist + 'styles.css' },
      { find: /^dialstudio$/, replacement: dist + 'index.js' },
    ],
    dedupe: ['react', 'react-dom', 'motion'],
  },
  server: {
    // Values the showcase writes are not watched (they are committed, see README); a rebuilt dist/ is picked up on reload.
    watch: { ignored: ['**/dialstudio/works/**'] },
    fs: { allow: ['..'] },
  },
  plugins: [dialkit()],
});
