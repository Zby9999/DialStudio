// Boolean controls render as a checkbox in the React and vanilla fixtures: a click or the
// space bar flips the control and the new value reaches the store.
// npm test runs this with the fixtures served; to run it alone, see CONTRIBUTING.md.
// DIALKIT_FIXTURE_URL overrides the fixture URL (default http://127.0.0.1:3011), and
// DIALKIT_PLAYWRIGHT can point to an existing Playwright installation.
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.DIALKIT_PLAYWRIGHT || "playwright"
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const base = process.env.DIALKIT_FIXTURE_URL || "http://127.0.0.1:3011";

// The value the store holds for the fixture panel: what persistence and the page both read.
const stored = (page, key) =>
  page.evaluate((key) => {
    const store = globalThis[Symbol.for("dialkit.v2.DialStore")];
    const panel = store.getPanels("panel")[0];
    return store.getValue(panel.id, key);
  }, key);

async function checkboxes(page, label) {
  const visible = page.getByRole("checkbox", { name: "Visible", exact: true });
  const muted = page.getByRole("checkbox", { name: "Muted", exact: true });
  await visible.waitFor();

  assert.equal(await page.getByRole("radio", { name: "Off", exact: true }).count(), 0, `${label}: no Off/On segments`);
  assert.equal(await visible.isChecked(), true, `${label}: Visible starts checked`);
  assert.equal(await muted.isChecked(), false, `${label}: Muted starts unchecked`);

  await visible.click();
  assert.equal(await visible.isChecked(), false, `${label}: click unchecks`);
  assert.equal(await stored(page, "visible"), false, `${label}: click reaches the store`);

  // The row's label text toggles too, like a native label.
  await page.locator(".dialkit-labeled-control-label", { hasText: "Muted" }).click();
  assert.equal(await muted.isChecked(), true, `${label}: clicking the label checks`);
  assert.equal(await stored(page, "muted"), true, `${label}: label click reaches the store`);

  // Keyboard: Tab from the text control lands on the checkbox; space flips it.
  await page.getByRole("textbox", { name: "Title", exact: true }).focus();
  await page.keyboard.press("Tab");
  assert.equal(await visible.evaluate((el) => el === document.activeElement), true, `${label}: Tab focuses the checkbox`);
  await page.keyboard.press("Space");
  assert.equal(await visible.isChecked(), true, `${label}: space checks`);
  assert.equal(await stored(page, "visible"), true, `${label}: space reaches the store`);
  await page.keyboard.press("Space");
  assert.equal(await stored(page, "visible"), false, `${label}: space again unchecks`);

  // A value set from outside the control (agent, reset) shows up in it.
  await page.evaluate(() => {
    const store = globalThis[Symbol.for("dialkit.v2.DialStore")];
    store.updateValue(store.getPanels("panel")[0].id, "visible", true);
  });
  for (let i = 0; i < 20 && !(await visible.isChecked()); i++) await page.waitForTimeout(50);
  assert.equal(await visible.isChecked(), true, `${label}: a store write shows in the checkbox`);
}

try {
  for (const framework of ["react", "vanilla"]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${base}/${framework}-checkbox.html`);
    await checkboxes(page, framework);
    assert.deepEqual(errors, [], `${framework}: no page errors`);
    await page.close();
    console.log(`${framework}: checkbox checks passed`);
  }
} finally {
  await browser.close();
}
