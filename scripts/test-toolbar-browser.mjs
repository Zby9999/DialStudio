// Version lifecycle in the timeline's Versions menu, for the React and vanilla fixtures.
// (Panels have no versions: the gallery was removed with browser storage, see docs/adr/0002.)
// npm test runs this with the fixtures served; to run it alone, see CONTRIBUTING.md.
// DIALKIT_FIXTURE_URL overrides the fixture URL (default http://127.0.0.1:3011), and
// DIALKIT_PLAYWRIGHT can point to an existing Playwright installation.
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.DIALKIT_PLAYWRIGHT || "playwright"
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const base = process.env.DIALKIT_FIXTURE_URL || "http://127.0.0.1:3011";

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
    for (const kind of ["-timeline"]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`${base}/${framework}${kind}.html`);
      const label = `${framework}${kind}`;
      await timelineMenu(page, label);
      assert.deepEqual(errors, [], `${label}: no page errors`);
      await page.close();
      console.log(`${label}: version lifecycle checks passed`);
    }
  }
} finally {
  await browser.close();
}
