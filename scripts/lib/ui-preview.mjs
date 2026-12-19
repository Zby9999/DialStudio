import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startDevProxy, startWriter } from '../../dist/host/index.js';
import { listWorks } from './studio-workbench.mjs';

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');

// The packaged host serves its own workbench. Only the page and its sidecars
// live in a disposable project, so even real writes never reach the showcase.
export async function preview(run) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dialstudio-gates-'));
  let browser, server, writer;
  try {
    await fs.mkdir(path.join(root, 'dialstudio'));
    listWorks(root, 'print', 'poster', 'motion', 'keys', 'small', 'wide', 'solo');
    await fs.copyFile('dist/vanilla/browser.global.js', path.join(root, 'vendor.js'));
    writer = await startWriter({ root });
    await fs.writeFile(path.join(root, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"></head>
      <body><output></output><script src="/vendor.js"></script><script>
        window.DIALKIT_WRITER = ${JSON.stringify(writer.config)};
        const hero = DialKit.createDialKit('Hero', {
          size: [40, 0, 100, 1], shape: { type: 'select', options: ['圆形', '长方形', '正方形'] },
          visible: true, pattern: { type: 'seed', default: 7 },
          scale: [0.85, 0, 1, 0.01],
        }, { id: 'hero', shortcuts: { size: { key: 's' } } });
        if (frameElement.dataset.dialstudioWork !== 'solo') DialKit.createDialKit('Motion', {
          enter: { type: 'spring', visualDuration: 0.4, bounce: 0.2 }
        }, { id: 'motion' });
        const output = document.querySelector('output');
        function draw() { output.value = JSON.stringify(hero.getValues()); }
        hero.subscribe(draw);
      </script></body></html>`);
    server = await startDevProxy({ root, serve: root, port: 0 });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    await run(browser, 'http://127.0.0.1:' + server.port + '/__dialstudio');
  } finally {
    try { await browser?.close(); } finally {
      try { await Promise.all([server?.close(), writer?.close()]); } finally { await fs.rm(root, { recursive: true, force: true }); }
    }
  }
}
