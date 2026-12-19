import { mkdir, readFile, writeFile } from 'node:fs/promises';

// Hosts and vendored plain HTML serve only the stylesheet. Embed the same
// faces Vite resolves relative to the source theme, including their licenses.
let css = await readFile('src/styles/theme.css', 'utf8');
for (const [url, file] of css.matchAll(/url\('\.\/fonts\/([\w-]+\.woff2)'\)/g)) {
  const bytes = await readFile(`src/styles/fonts/${file}`);
  css = css.replace(url, `url('data:font/woff2;base64,${bytes.toString('base64')}')`);
}
for (const license of ['OFL.txt', 'ChakraPetch-OFL.txt']) {
  css += `\n/*! ${await readFile('src/styles/fonts/' + license, 'utf8')} */\n`;
}
await mkdir('dist/vanilla', { recursive: true });
await writeFile('dist/styles.css', css);
await writeFile('dist/vanilla/styles.css', css);
// The production stylesheet (Ticket #20): the `production` export condition of both stylesheets. A production page
// draws none of the workbench, so it needs none of its styles or fonts.
await mkdir('dist/production', { recursive: true });
await writeFile('dist/production/styles.css', '/* dialstudio: production pages draw no workbench, so there is nothing to style. */\n');
