// node scripts/check-reach.mjs <workbench url>... [--viewport 1280x800]
//
// The automatic check of issue #32 on a running project: in each workbench address (`/__dialstudio`, or
// `/__dialstudio?page=/path` for another page), every control is reached in at most two clicks and no Section needs
// scrolling (scripts/lib/reach.mjs says exactly what counts). Headless; prints one line per Subject and every
// problem, exits 1 when there is one. DIALKIT_PLAYWRIGHT may point to an existing Playwright installation.
import { checkReach } from './lib/reach.mjs';

const args = process.argv.slice(2);
let viewport = { width: 1280, height: 800 };
const urls = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--viewport') {
    const [width, height] = (args[++i] ?? '').split('x').map(Number);
    if (!width || !height) throw new Error('--viewport takes <width>x<height>');
    viewport = { width, height };
  } else urls.push(args[i]);
}
if (!urls.length) {
  console.error('usage: node scripts/check-reach.mjs <workbench url>... [--viewport 1280x800]');
  process.exit(2);
}

const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || 'playwright');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let problems = 0;
let controls = 0;
try {
  for (const url of urls) {
    const page = await browser.newPage({ viewport });
    await page.goto(url, { waitUntil: 'load', timeout: 180_000 });
    const result = await checkReach(page);
    console.log(`${url} (sidebar ${result.viewport}px tall, at most ${result.clicks} clicks)`);
    for (const subject of result.subjects) {
      const tallest = Math.max(0, ...subject.sections.map((s) => s.height));
      console.log(`  ${subject.label ?? '(one Subject)'}: ${subject.controls} controls, ${subject.sections.length} Sections, tallest ${tallest}px`);
      controls += subject.controls;
    }
    for (const problem of result.problems) console.log(`  ✗ ${problem}`);
    problems += result.problems.length;
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(problems ? `✗ ${problems} problems` : `✓ ${controls} controls, each in at most two clicks; no Section scrolls`);
process.exit(problems ? 1 : 0);
