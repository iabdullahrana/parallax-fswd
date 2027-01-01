const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const path = require("node:path");

const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const id = "browser-" + Date.now();
const expected = process.env.SCORE === "tide" ? "The Ferryman" : "The Twins";
let browser;
let director;
let operator;
let critic;

async function desk(role, viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  await page.goto(base + "/#/?show=" + id);
  await page.getByRole("radio", { name: new RegExp(role, "i") }).check();
  await page
    .getByLabel("Access phrase")
    .fill(process.env[role.toUpperCase() + "_PASSWORD"] || role + "-local");
  await page.getByRole("button", { name: "Enter studio" }).click();
  await page.getByRole("heading", { name: expected, exact: true }).waitFor();
  return page;
}

before(async () => {
  browser = await chromium.launch(
    process.env.BROWSER_EXECUTABLE
      ? { executablePath: process.env.BROWSER_EXECUTABLE }
      : { channel: process.env.BROWSER_CHANNEL || "msedge" },
  );
});
after(() => browser?.close());

test("director opens the show, previews the preferred target and queues one instruction", async () => {
  director = await desk("director", { width: 1440, height: 1000 });
  if (process.env.SCREENSHOT_DIR)
    await director.screenshot({
      path: path.join(process.env.SCREENSHOT_DIR, "parallax-stage.png"),
      fullPage: true,
    });
  await director.getByRole("button", { name: "Open show" }).click();
  await director
    .getByRole("status")
    .filter({ hasText: "The show is open." })
    .waitFor();
  await director.getByRole("button", { name: "Use preferred target" }).click();
  await director.waitForFunction(() =>
    document.querySelector(".controls input")?.value.includes(","),
  );
  await director.getByRole("button", { name: "Preview", exact: true }).click();
  await director.getByText(/Legal preview/).waitFor();
  await director.getByRole("button", { name: "Queue target" }).click();
  await director
    .getByRole("status")
    .filter({ hasText: "Instruction queued for playback." })
    .waitFor();
  await director.getByText("Queued target", { exact: true }).waitFor();
});

test("operator records an actual stall, director sees it, and historical version survives reload", async () => {
  assert.ok(director);
  operator = await desk("operator", { width: 390, height: 844 });
  const viewport = await operator.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    width: innerWidth,
  }));
  assert.ok(viewport.doc <= viewport.width, JSON.stringify(viewport));
  if (process.env.SCREENSHOT_DIR)
    await operator.screenshot({
      path: path.join(process.env.SCREENSHOT_DIR, "parallax-mobile.png"),
      fullPage: true,
    });
  await operator
    .getByLabel("Playback outcome")
    .selectOption({ label: "Stall A" });
  await operator.getByRole("button", { name: "Record outcome" }).click();
  await operator
    .getByRole("status")
    .filter({ hasText: "Outcome recorded." })
    .waitFor();
  await director.getByText("Used", { exact: true }).waitFor();
  await operator.getByLabel("Decision version").selectOption("2");
  await operator
    .getByRole("status")
    .filter({ hasText: "Pinned to decision v2" })
    .waitFor();
  await operator.reload();
  await operator.getByText("Queued target", { exact: true }).waitFor();
  assert.ok(operator.url().includes("v=2"));
  assert.equal(
    await operator.getByRole("button", { name: "Record outcome" }).isDisabled(),
    true,
  );
});

test("critic can traverse a policy branch, inspect evidence, and open a historical stage from the journal", async () => {
  critic = await desk("critic", { width: 1200, height: 900 });
  await critic.getByLabel("Decision version").selectOption("0");
  await critic.getByRole("link", { name: "Policy", exact: true }).click();
  await critic.getByRole("button", { name: "Calculate policy" }).click();
  await critic.getByRole("button", { name: /^Stall A/ }).click();
  await critic.getByRole("button", { name: "Previous branch" }).waitFor();
  await critic.getByRole("link", { name: "Journal", exact: true }).click();
  await critic.getByLabel("Decision version").selectOption("");
  await critic.getByRole("link", { name: "v2", exact: true }).click();
  await critic.getByText("Queued target", { exact: true }).waitFor();
  assert.equal(
    await critic.getByRole("button", { name: "Record outcome" }).count(),
    0,
  );
  await critic.getByRole("link", { name: "Score editor" }).click();
  await critic.getByLabel("Cue beat").fill("1");
  await critic.getByRole("button", { name: "Evaluate draft" }).click();
  await critic.getByRole("heading", { name: "No guaranteed policy" }).waitFor();
  await critic.getByLabel("Stall cube A").check();
  await critic.getByText(/Pixel 1 never appears/).waitFor();
});
