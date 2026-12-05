// Version lifecycle in the toolbar, for the React and vanilla fixtures: panels use the
// version gallery, timelines still use the Versions menu.
// npm test runs this with the fixtures served; to run it alone, see CONTRIBUTING.md.
// DIALKIT_FIXTURE_URL overrides the fixture URL (default http://127.0.0.1:3011), and
// DIALKIT_PLAYWRIGHT can point to an existing Playwright installation.
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.DIALKIT_PLAYWRIGHT || "playwright"
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const base = process.env.DIALKIT_FIXTURE_URL || "http://127.0.0.1:3011";

async function panelGallery(page, label) {
  const create = page.getByRole("button", { name: "New version", exact: true });
  const thumbs = page.locator(".dialkit-version-thumb");
  const strip = page.getByRole("listbox", { name: "Versions", exact: true });
  const frame = (name) => strip.getByRole("option", { name, exact: true });
  const names = () => thumbs.locator(".dialkit-version-thumb-label").allInnerTexts();
  const settle = () => page.locator(".dialkit-appshot").waitFor({ state: "detached" });
  const remove = async (name) => {
    await page.getByRole("button", { name: `Delete ${name}`, exact: true }).focus();
    await page.keyboard.press("Enter");
  };

  await create.waitFor();
  assert.equal(await create.isEnabled(), true, `${label}: New version enabled`);
  assert.equal(await strip.isVisible(), false, `${label}: no thumbnails with one version`);
  await create.click();
  await settle();
  assert.deepEqual(await names(), ["V1", "V2"], `${label}: V2 created`);
  assert.equal(await thumbs.nth(1).getAttribute("data-active"), "true", `${label}: new version selected`);

  // Edits after saving belong to the selected version; switching restores each one's values.
  // Switching animates the panel across, so the value lands a moment after the click.
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  const valueBecomes = async (want, message) => {
    for (let i = 0; i < 50 && (await title.inputValue()) !== want; i++) await page.waitForTimeout(100);
    assert.equal(await title.inputValue(), want, message);
  };
  await title.fill("Saved");
  await frame("V1").click();
  await valueBecomes("Original", `${label}: V1 keeps its value`);
  await frame("V2").click();
  await valueBecomes("Saved", `${label}: V2 keeps its value`);

  await create.click();
  await settle();
  assert.deepEqual(await names(), ["V1", "V2", "V3"], `${label}: V3 created`);
  await remove("V2");
  await thumbs.nth(1).locator(".dialkit-version-thumb-label").filter({ hasText: "V3" }).waitFor();
  assert.deepEqual(await names(), ["V1", "V3"], `${label}: V2 deleted`);
  await remove("V3");
  await strip.waitFor({ state: "hidden" });
  assert.equal(await create.isEnabled(), true, `${label}: New version enabled after deleting`);
}

async function timelineMenu(page, label) {
  const trigger = page.getByRole("button", { name: "Versions", exact: true });
  const item = (name) => page.getByRole("menuitem", { name, exact: true });
  const open = async () => {
    await trigger.press("ArrowDown");
    await page.getByRole("menu").waitFor();
  };
  const create = async () => {
    await open();
    await item("New version").press("Enter");
  };
  const current = async () => (await trigger.innerText()).trim();

  assert.equal(await trigger.isEnabled(), true, `${label}: Versions enabled`);
  await create();
  assert.equal(await current(), "V2", `${label}: V2 created`);
  assert.equal(await trigger.getAttribute("aria-expanded"), "false");
  await create();
  assert.equal(await current(), "V3", `${label}: V3 created`);
  await open();
  await item("Delete V2").press("Enter");
  await item("New version").press("Enter");
  assert.equal(await current(), "V4", `${label}: numbering continues after a delete`);
  await open();
  for (const name of ["V3", "V4"]) await item(`Delete ${name}`).press("Enter");
  assert.equal(await trigger.isEnabled(), true);
  await item("New version").press("Enter");
  assert.equal(await current(), "V2", `${label}: numbering restarts when only V1 is left`);
  await open();
  await page.getByRole("menuitemradio", { name: "V2", exact: true }).press("Escape");
  assert.equal(await trigger.getAttribute("aria-expanded"), "false");
  assert.equal(await trigger.evaluate((el) => el === document.activeElement), true, `${label}: Escape returns focus`);
}

try {
  for (const framework of ["react", "vanilla"]) {
    for (const kind of ["", "-timeline"]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`${base}/${framework}${kind}.html`);
      const label = `${framework}${kind}`;
      await (kind ? timelineMenu : panelGallery)(page, label);
      assert.deepEqual(errors, [], `${label}: no page errors`);
      await page.close();
      console.log(`${label}: version lifecycle checks passed`);
    }
  }
} finally {
  await browser.close();
}
