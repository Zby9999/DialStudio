import { mkdir, readFile, writeFile } from 'node:fs/promises';

const css = await readFile('src/styles/theme.css', 'utf8');
await mkdir('dist/vanilla', { recursive: true });
await writeFile('dist/styles.css', css);
// Plain HTML can run entirely offline. Keep the shared theme and its font
// fallback, with no remote font request in the dependency-free entry.
await writeFile('dist/vanilla/styles.css', css.replace(/^@import\s+url\([^\n]+\);\s*\n/gm, ''));
// The production stylesheet (Ticket #20): the `production` export condition of both stylesheets. A production page
// draws none of the workbench, so it needs none of its styles or fonts.
await mkdir('dist/production', { recursive: true });
await writeFile('dist/production/styles.css', '/* dialstudio: production pages draw no workbench, so there is nothing to style. */\n');
