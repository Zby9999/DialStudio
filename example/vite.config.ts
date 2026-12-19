import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { dialkit } from 'mallestudio/vite';

export default defineConfig({
  // dialkit() adds "Save changes" to the panels while the dev server runs.
  plugins: [react(), dialkit()],
});
