// A site with no bundler and no package.json, for test-vanilla-host-browser.mjs: plain scripts, the vanilla
// adapter from a vendored browser build (global DialKit). The same Subject as the Vite and Next.js fixtures.
const hero = DialKit.createDialKit('Hero', { size: [40, 0, 100, 1], gap: [8, 0, 32, 1] }, { id: 'hero' });
hero.subscribe((values) => {
  document.getElementById('size').textContent = String(values.size);
  document.getElementById('gap').textContent = String(values.gap);
  document.getElementById('box').style.width = `${values.size}%`;
}, true);
DialKit.createDialRoot({ defaultOpen: true, theme: 'light' });

window.__load = Math.random();
