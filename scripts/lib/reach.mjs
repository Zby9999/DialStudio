// Can every control in the workbench be reached in two clicks, and does every Section fit the sidebar without
// scrolling? (issue #32). Run on a workbench page (`/__dialstudio`) already loaded in Playwright.
//
//   - Reach: click the Subject's initial (one click; none when it is the one shown or the only one), then, when the
//     control's Section starts collapsed, its header (the second). The control must then be drawn: in the DOM, with a
//     size, not hidden. Scrolling the sidebar to it is not a click.
//   - No scrolling within a Section: an open Section, header and controls, is no taller than the sidebar's visible
//     height, so all of it can be seen at once; and nothing inside it scrolls on its own.
//
// Returns { subjects: [{ label, controls, sections: [{ label, controls, height }] }], viewport, clicks, problems }.

const SUBJECT_BUTTONS = '[data-dialstudio-subjects] button';
const PANEL = '.dialstudio-sidebar-panel';
const SECTIONS = `${PANEL} .dialkit-folder:not(.dialkit-folder-root)`;

export async function checkReach(page, { settle = 400 } = {}) {
  await page.waitForSelector(`${PANEL} .dialkit-folder-root`, { timeout: 60_000 });
  const problems = [];
  const subjects = [];
  let clicks = 0;
  const buttons = await page.$$eval(SUBJECT_BUTTONS, (els) => els.map((el) => el.getAttribute('aria-label')));
  const labels = buttons.length ? buttons : [null];
  for (let i = 0; i < labels.length; i++) {
    let used = 0;
    if (labels[i] !== null) {
      const button = page.locator(SUBJECT_BUTTONS).nth(i);
      if ((await button.getAttribute('aria-pressed')) !== 'true') {
        await button.click();
        used++;
        await page.waitForTimeout(settle);
      }
    }
    const count = await page.locator(SECTIONS).count();
    const sections = [];
    for (let s = 0; s < count; s++) {
      const section = page.locator(SECTIONS).nth(s);
      const header = section.locator('.dialkit-folder-header-top').first();
      let sectionClicks = used;
      if ((await header.getAttribute('aria-expanded')) === 'false') {
        await header.click();
        sectionClicks++;
        await page.waitForTimeout(settle);
      }
      const measured = await section.evaluate((el) => {
        const scroller = el.closest('.dialstudio-sidebar');
        const label = el.querySelector('.dialkit-folder-title')?.textContent?.trim() ?? '';
        const rows = [...(el.querySelector('.dialkit-folder-inner')?.children ?? [])];
        // A control's row is a `display: contents` wrapper: it is drawn when something in it has a box and is visible.
        const drawn = (row) => [row, ...row.querySelectorAll('*')].some((node) => {
          const box = node.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && node.checkVisibility({ visibilityProperty: true });
        });
        const inner = [...el.querySelectorAll('*')].filter((node) => {
          const style = getComputedStyle(node);
          return /(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1;
        });
        return {
          label,
          controls: rows.length,
          hidden: rows.filter((row) => !drawn(row)).map((row) => row.textContent?.trim().slice(0, 20)),
          height: Math.round(el.getBoundingClientRect().height),
          viewport: scroller ? scroller.clientHeight : innerHeight,
          scrolls: inner.length,
        };
      });
      const where = `${labels[i] ?? 'the Subject'} › ${measured.label}`;
      if (sectionClicks > 2) problems.push(`${where}: ${sectionClicks} clicks to reach its controls`);
      if (measured.hidden.length) problems.push(`${where}: ${measured.hidden.length} controls not drawn after opening it (${measured.hidden.join(', ')})`);
      if (measured.height > measured.viewport) problems.push(`${where}: ${measured.height}px tall, more than the ${measured.viewport}px the sidebar shows, so it scrolls`);
      if (measured.scrolls) problems.push(`${where}: something inside it scrolls on its own`);
      clicks = Math.max(clicks, sectionClicks);
      sections.push({ label: measured.label, controls: measured.controls, height: measured.height, viewport: measured.viewport });
    }
    // Controls in no Section sit at the top of the Subject, drawn with it.
    const loose = await page.$$eval(`${PANEL} .dialkit-folder-root > .dialkit-folder-content > .dialkit-folder-inner > *:not(.dialkit-folder)`, (els) =>
      els.filter((el) => [el, ...el.querySelectorAll('*')].some((node) => node.getBoundingClientRect().height > 0)).length);
    subjects.push({ label: labels[i], controls: sections.reduce((n, s) => n + s.controls, 0) + loose, loose, sections });
  }
  const viewport = await page.$eval('.dialstudio-sidebar', (el) => el.clientHeight).catch(() => null);
  return { subjects, viewport, clicks, problems };
}
