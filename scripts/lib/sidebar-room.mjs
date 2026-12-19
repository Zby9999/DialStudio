// Measures the sidebar as drawn, for calibrating the label limits and Section and Subject capacity (Issue #34):
// the panel's width, a row's height and pitch, a Section's height, the height the panel shows at common window sizes,
// and how many CJK characters each kind of label can take before it runs into its value or out of its row.
//
// It serves a scratch copy of the showcase (showcase-server.mjs: the Subjects' values as last committed), opens the
// workbench in headless Chrome at each window size, and for every label it finds, in every Subject, sets the label to
// 1, 2, 3… copies of "字" until the row no longer fits it. The page is a scratch copy, so nothing it does reaches the
// checkout. Used by scripts/measure-sidebar.mjs (prints the numbers) and scripts/test-label-room-browser.mjs (checks
// the limits against them). The numbers and how the limits follow from them are in docs/label-limits.md.
import fs from 'node:fs';
import path from 'node:path';
import { copyShowcase, serveShowcase } from './showcase-server.mjs';

const root = path.resolve(import.meta.dirname, '../..');

/**
 * Browser viewports, not screens: a 13-inch laptop's Chrome window less its tabs and address bar (1280×800 less 80:
 * 1280×720), a 15-inch one's (1440×900 less 90: 1440×810), and a full-HD desktop's (1920×1080 less 90: 1920×990).
 */
export const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1440, height: 810 },
  { width: 1920, height: 990 },
];

/**
 * Measure the showcase's sidebar at each of `viewports`. A select's label is probed once for each option width in
 * `optionWidths` (CJK characters shown as its value). Resolves to { viewports: [{ viewport, geometry, sections,
 * rooms }], subjectTitle }, where `rooms` maps a place ("control/colour", "valueName", "section", "button", "option",
 * "control/select@4"…) to the narrowest room found there: { fits, label, subject, note }.
 */
export async function measureSidebar({ viewports = VIEWPORTS, optionWidths = [4] } = {}) {
  const { chromium } = await import(process.env.DIALKIT_PLAYWRIGHT || path.join(root, 'node_modules/playwright/index.mjs'));
  const copy = copyShowcase();
  const server = await serveShowcase(copy);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const out = { viewports: [], subjectTitle: null };
  try {
    for (const viewport of viewports) {
      const page = await browser.newPage({ viewport, colorScheme: 'dark', deviceScaleFactor: 1 });
      await page.goto(`${server.origin}/__dialstudio`);
      await page.locator('[data-dialstudio-sidebar] .dialkit-panel').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(800);
      const buttons = page.locator('button.dialstudio-subject');
      const count = await buttons.count();
      if (!count) throw new Error('the showcase shows no Subject to measure');
      const rooms = {};
      const sections = [];
      let geometry;
      for (let i = 0; i < count; i++) {
        await buttons.nth(i).click();
        await page.waitForTimeout(400);
        const subject = await buttons.nth(i).getAttribute('aria-label');
        const result = await page.evaluate(measure, optionWidths);
        geometry ??= result.geometry;
        sections.push(...result.sections.map((section) => ({ subject, ...section })));
        for (const label of result.labels) narrowest(rooms, label.place, { ...label, subject });
      }
      // A select's options, as its dropdown draws them: open the first select and probe its first option.
      for (let i = 0; i < count && !rooms.option; i++) {
        await buttons.nth(i).click();
        await page.waitForTimeout(300);
        const trigger = page.locator('[data-dialstudio-sidebar] .dialkit-select-trigger').first();
        if (!(await trigger.count())) continue;
        await trigger.click();
        await page.waitForTimeout(300);
        const option = await page.evaluate(measureOption);
        if (option) rooms.option = { ...option, subject: await buttons.nth(i).getAttribute('aria-label') };
        await page.keyboard.press('Escape');
      }
      // A Section's height: a fixed part (its title row and border) and one pitch per control, from the open Sections
      // that hold plain rows only; the largest fixed part, to be safe.
      const plain = sections.filter((section) => section.open && section.plain && section.controls > 0);
      geometry.sectionBase = plain.length ? Math.max(...plain.map((section) => Math.round((section.height - geometry.pitch * section.controls) * 10) / 10)) : null;
      out.viewports.push({ viewport, geometry, sections, rooms });
      await page.close();
    }
    // A Subject's own label, drawn only on a panel outside the workbench (the workbench shows its initials instead).
    const page = await browser.newPage({ viewport: viewports[0], colorScheme: 'dark', deviceScaleFactor: 1 });
    await page.goto(`${server.origin}/lone.html`);
    await page.locator('.dialkit-folder-title-root').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    out.subjectTitle = await page.evaluate(measureRootTitle);
    await page.close();
  } finally {
    await browser.close();
    await server.close();
    fs.rmSync(copy.scratch, { recursive: true, force: true });
  }
  return out;
}

/**
 * How high a Subject of `sections` Sections, one of them open with `controls` plain rows and the rest closed, is in
 * the panel, and how much the panel shows below its header: from a viewport's measured geometry.
 */
export function capacityHeight(geometry, sections, controls) {
  for (const name of ['sectionBase', 'pitch', 'visible', 'bottomPadding']) {
    if (typeof geometry[name] !== 'number') throw new Error(`the sidebar's ${name} was not measured`);
  }
  return { height: sections * geometry.sectionBase + controls * geometry.pitch, usable: geometry.visible - geometry.bottomPadding };
}

function narrowest(rooms, place, label) {
  if (!rooms[place] || label.fits < rooms[place].fits) rooms[place] = label;
}

// ---- In the page ----

/** Geometry and every label's room in the Subject on show. */
function measure(optionWidths) {
  const sidebar = document.querySelector('[data-dialstudio-sidebar]');
  const panel = sidebar.querySelector('.dialkit-panel');
  const root = panel.querySelector('.dialkit-folder-root');
  const header = root.querySelector(':scope > .dialkit-panel-header');
  const box = (el) => el.getBoundingClientRect();
  const px = (n) => Math.round(n * 10) / 10;
  const css = (el, name) => parseFloat(getComputedStyle(el).getPropertyValue(name));
  // The element that scrolls the panel: the nearest ancestor of the root folder whose content overflows it.
  let scroller = root.parentElement;
  while (scroller && scroller !== document.body && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
  const sections = [...root.querySelectorAll(':scope > .dialkit-folder-content > .dialkit-folder-inner > .dialkit-folder')];
  const ROW = '.dialkit-slider-wrapper, .dialkit-select-row, .dialkit-labeled-control, .dialkit-color-host, .dialkit-image-host, .dialkit-button, .dialkit-text-control, .dialkit-pair, .dialkit-folder';
  /** A container's rows: drawn, and not inside another of its rows (a pair's two sliders are one row). */
  const rowsIn = (el) => [...el.querySelectorAll(ROW)].filter((row) => {
    if (box(row).height === 0) return false;
    for (let up = row.parentElement; up && up !== el; up = up.parentElement) if (up.matches(ROW)) return false;
    return true;
  });
  const rows = [...panel.querySelectorAll(ROW)].filter((row) => !row.matches('.dialkit-folder') && box(row).height > 0);
  const standard = rows.filter((el) => Math.round(box(el).height) === Math.round(css(document.documentElement, '--dial-row-height') || 26));
  const pitch = (() => {
    for (let i = 1; i < standard.length; i++) {
      const a = box(standard[i - 1]);
      const b = box(standard[i]);
      if (b.top > a.top && b.top - a.bottom < 20) return px(b.top - a.top);
    }
    return null;
  })();
  const sectionHeader = sections[0]?.querySelector(':scope > .dialkit-folder-header');
  const geometry = {
    window: [innerWidth, innerHeight],
    sidebar: px(box(sidebar).width),
    panel: px(box(panel).width),
    row: standard[0] ? px(box(standard[0]).height) : null,
    pitch,
    sectionHeader: sectionHeader ? px(box(sectionHeader).height) : null,
    panelHeader: px(box(header).height),
    visible: scroller ? px(Math.min(box(scroller).bottom, innerHeight) - box(header).bottom) : null,
    // Below the last Section, inside the panel.
    bottomPadding: px(box(root.parentElement).bottom - box(root).bottom),
  };
  // Each Section: its controls (direct rows, a nested folder counts as its own) and its height when open.
  const sectionInfo = sections.map((section) => {
    const inner = section.querySelector(':scope > .dialkit-folder-content > .dialkit-folder-inner');
    return {
      label: section.querySelector('.dialkit-folder-title')?.textContent,
      controls: inner ? rowsIn(inner).length : 0,
      height: px(box(section).height),
      open: section.dataset.open === 'true',
      // Rows of one height only: no nested folder, curve editor or other tall control.
      plain: !!inner && rowsIn(inner).every((row) => !row.matches('.dialkit-folder') && Math.round(box(row).height) === geometry.row),
    };
  });

  const labels = [];
  const CJK = '字';
  /** The most CJK characters `el` can hold while `fits()` holds, then its text put back. */
  const probe = (el, fits) => {
    const was = el.textContent;
    let n = 0;
    for (let k = 1; k <= 40; k++) {
      el.textContent = CJK.repeat(k);
      if (!fits()) break;
      n = k;
    }
    el.textContent = was;
    return n;
  };
  const inRow = (el, row, padRight) => box(el).right <= box(row).right - padRight + 0.5;
  const before = (a, b, gap) => box(a).right + gap <= box(b).left + 0.5;
  const fullyShown = (el) => el.scrollWidth <= el.clientWidth + 1;
  const gap = css(panel, '--dial-label-gap') || 8;
  /** The widest value each kind is measured against. */
  const WORST = { slider: '-100', colour: 'rgba(255,255,255,0.125)' };
  /** How wide `text` is in `el`'s font, with `el`'s horizontal padding. */
  const textWidth = (el, text) => {
    const style = getComputedStyle(el);
    // Canvas does not reliably support font-variant-numeric. Shape the sample like the control.
    const sample = document.createElement('span');
    sample.style.cssText = 'position: fixed; visibility: hidden; width: max-content; white-space: pre';
    sample.style.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    sample.style.fontVariantNumeric = style.fontVariantNumeric;
    sample.textContent = text;
    document.body.append(sample);
    const width = box(sample).width;
    sample.remove();
    return width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
  };
  const pad = css(panel, '--dial-control-padding-x') || 8;

  for (const row of panel.querySelectorAll('.dialkit-slider')) {
    const label = row.querySelector('.dialkit-slider-label-text');
    const value = row.querySelector('.dialkit-slider-value');
    if (!label || !value || box(row).width === 0) continue;
    const pair = row.closest('.dialkit-pair');
    // The value as wide as a four-character one ("-100"), right-aligned where the showcase's own value ends.
    const right = box(value).right;
    const need = textWidth(value, WORST.slider);
    labels.push({
      place: pair ? 'valueName' : 'control/slider',
      label: label.textContent,
      note: `${pair ? 'pair ' : ''}slider ${px(box(row).width)}px wide, value "${WORST.slider}" ${px(need)}px`,
      fits: probe(label, () => box(label).right + gap <= right - need + 0.5),
    });
  }
  for (const row of panel.querySelectorAll('.dialkit-select-row')) {
    const label = row.querySelector('.dialkit-select-label');
    const right = row.querySelector('.dialkit-select-right');
    const value = row.querySelector('.dialkit-select-value');
    const trigger = row.querySelector('.dialkit-select-trigger');
    if (!label || !right || !value || !trigger || box(row).width === 0) continue;
    const was = value.textContent;
    for (const width of optionWidths) {
      value.textContent = CJK.repeat(width);
      labels.push({
        place: `control/select@${width}`,
        label: label.textContent,
        note: `select, value of ${width} CJK (${px(box(right).width)}px with its chevron)`,
        fits: probe(label, () => before(label, right, gap) && inRow(right, trigger, 4)),
      });
    }
    value.textContent = was;
  }
  for (const row of panel.querySelectorAll('.dialkit-checkbox-row')) {
    const label = row.querySelector('.dialkit-labeled-control-label');
    labels.push({ place: 'control/checkbox', label: label.textContent, note: 'checkbox', fits: probe(label, () => inRow(label, row, pad)) });
  }
  for (const row of panel.querySelectorAll('.dialkit-labeled-control:not(.dialkit-checkbox-row)')) {
    const label = row.querySelector('.dialkit-labeled-control-label');
    const value = label?.nextElementSibling;
    if (!label || !value || box(row).width === 0) continue;
    const text = value.matches('input, textarea');
    // A text value fills what the label leaves; it must keep room for a 7-character hex, as a colour's value does.
    const reserve = 63;
    labels.push({
      // A segmented choice's label is the transition control's own ("Type"), not one people write.
      place: text ? 'control/text' : 'segmented',
      label: label.textContent,
      note: text ? `text, value keeps ${reserve}px` : `${value.className}, ${px(box(value).width)}px`,
      fits: probe(label, () => (text ? box(value).width >= reserve : before(label, value, gap) && inRow(value, row, 0))),
    });
  }
  for (const row of panel.querySelectorAll('.dialkit-color-control')) {
    const label = row.querySelector('.dialkit-color-label');
    const value = row.querySelector('.dialkit-color-value');
    const swatch = row.querySelector('.dialkit-color-swatch');
    if (!label || !value || !swatch || box(row).width === 0) continue;
    // The widest value a colour shows: rgba() with a three-decimal alpha, in full, before the swatch.
    const end = box(swatch).left - (css(panel, '--dial-inline-gap') || 8);
    const need = textWidth(value, WORST.colour);
    labels.push({ place: 'control/colour', label: label.textContent, note: `colour, value "${WORST.colour}" ${px(need)}px`, fits: probe(label, () => box(label).right + gap <= end - need + 0.5) });
  }
  for (const row of panel.querySelectorAll('.dialkit-image-control')) {
    const label = row.querySelector('.dialkit-image-label');
    const value = row.querySelector('.dialkit-image-value');
    if (!label || !value || box(row).width === 0) continue;
    labels.push({ place: 'control/image', label: label.textContent, note: `image, file name "${value.textContent}" shown in full`, fits: probe(label, () => fullyShown(value) && before(label, value, gap)) });
  }
  for (const button of panel.querySelectorAll('button.dialkit-button')) {
    if (box(button).width === 0) continue;
    // An action's label wraps rather than overflowing: it fits while the button keeps one row's height.
    const height = box(button).height;
    labels.push({ place: 'button', label: button.textContent, note: `action button ${px(box(button).width)}px`, fits: probe(button, () => box(button).height <= height + 0.5) });
  }
  for (const section of sections) {
    const title = section.querySelector(':scope > .dialkit-folder-header .dialkit-folder-title');
    const rowEl = title?.parentElement;
    if (!title) continue;
    labels.push({ place: 'section', label: title.textContent, note: `title row ${px(box(rowEl).width)}px`, fits: probe(title, () => inRow(title, rowEl, 0)) });
  }
  return { geometry, sections: sectionInfo, labels };
}

/** The first option of the open dropdown: how many CJK characters it holds before it overflows its item. */
function measureOption() {
  const item = document.querySelector('.dialkit-select-option');
  if (!item) return null;
  const list = item.parentElement;
  const was = item.textContent;
  // At rest: the dropdown opens with a scale transition, which would shrink every box.
  list.style.transform = 'none';
  const height = item.getBoundingClientRect().height;
  const listWidth = list.getBoundingClientRect().width;
  let n = 0;
  for (let k = 1; k <= 40; k++) {
    item.textContent = '字'.repeat(k);
    if (item.getBoundingClientRect().height > height + 0.5 || item.scrollWidth > item.clientWidth + 1) break;
    n = k;
  }
  item.textContent = was;
  list.style.transform = '';
  return { fits: n, note: `dropdown ${Math.round(listWidth * 10) / 10}px, item "${was}"` };
}

/** A lone panel's title row: how many CJK characters its Subject's label can take beside the toolbar. */
function measureRootTitle() {
  const title = document.querySelector('.dialkit-folder-title-root');
  const row = title.parentElement;
  const box = (el) => el.getBoundingClientRect();
  const height = box(title).height;
  const was = title.textContent;
  let n = 0;
  for (let k = 1; k <= 40; k++) {
    title.textContent = '字'.repeat(k);
    if (box(title).right > box(row).right + 0.5 || box(title).height > height + 0.5 || row.scrollWidth > row.clientWidth + 1) break;
    n = k;
  }
  title.textContent = was;
  return { fits: n, size: parseFloat(getComputedStyle(title).fontSize), row: Math.round(box(row).width * 10) / 10 };
}
