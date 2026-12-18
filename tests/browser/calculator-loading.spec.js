import { test, expect } from "@playwright/test";

const entryRequest = url => /\/(?:calc\.js|planner-ui\.js|calc\.css)(?:\?|$)/.test(url);
async function ready(page) { await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached(); }
async function openFromToolbar(page) { await page.locator("#toolCalc").click(); await expect(page.locator("#gtnhCalcOverlay")).toBeVisible(); }
async function expectCalculatorStyle(page) {
  const position = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.className = "gtnhCalcToast";
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).position;
    probe.remove();
    return value;
  });
  expect(position).toBe("fixed");
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem("gtnhnei_help_seen", "1"); localStorage.setItem("gtnh_atlas_intro_hidden_v1", "1"); });
  await page.goto("./"); await ready(page);
});

test("calculator loads once on demand, opens styled and reopens without more entry requests", async ({ page }) => {
  const requests = [];
  page.on("request", request => { if (entryRequest(request.url())) requests.push(request.url()); });
  await page.reload(); await ready(page);
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => window.GTNH_CALC)).toBeUndefined();
  await expect(page.locator("#gtnhCalcOverlay")).toHaveCount(0);
  await openFromToolbar(page); await expectCalculatorStyle(page);
  for (const name of ["calc.js", "planner-ui.js", "calc.css"]) expect(requests.filter(url => url.includes(`/${name}`)).length).toBe(1);
  await page.locator("#gtnhCalcClose").click(); await openFromToolbar(page);
  for (const name of ["calc.js", "planner-ui.js", "calc.css"]) expect(requests.filter(url => url.includes(`/${name}`)).length).toBe(1);
});

test("delayed calculator double clicks share one module and stylesheet load", async ({ page }) => {
  const errors = [], requests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => { if (entryRequest(request.url())) requests.push(request.url()); });
  let releaseModule;
  const gate = new Promise(resolve => { releaseModule = resolve; });
  let delayFirst = true;
  await page.route(/\/calc\.js(?:\?|$)/, async route => {
    if (delayFirst) { delayFirst = false; await gate; }
    await route.continue();
  });
  await page.locator("#toolCalc").evaluate(button => { button.click(); button.click(); });
  await expect.poll(() => requests.filter(url => url.includes("/calc.js")).length).toBe(1);
  expect(requests.filter(url => url.includes("/calc.css")).length).toBe(1);
  await expect(page.locator("#gtnhCalcOverlay")).toHaveCount(0);
  releaseModule();
  await expect(page.locator("#gtnhCalcOverlay")).toBeVisible(); await expectCalculatorStyle(page);
  expect(requests.filter(url => url.includes("/calc.js")).length).toBe(1);
  expect(requests.filter(url => url.includes("/planner-ui.js")).length).toBe(1);
  expect(requests.filter(url => url.includes("/calc.css")).length).toBe(1);
  expect(errors).toEqual([]);
});

for (const kind of ["js", "css"]) test(`calculator ${kind} failure retries only the failed entry asset`, async ({ page }) => {
  const errors = [], requests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => { if (entryRequest(request.url())) requests.push(request.url()); });
  let failed = false;
  await page.route(new RegExp(`\\/calc\\.${kind}(?:\\?|$)`), async route => {
    if (!failed) { failed = true; await route.fulfill({ status: 503, contentType: "text/plain", body: "temporary test failure" }); }
    else await route.continue();
  });
  await page.locator("#toolCalc").click();
  await expect(page.locator("#atlasNotice")).toContainText("Calculator could not load. Check your connection and try again.");
  await expect(page.locator("#gtnhCalcOverlay")).not.toBeVisible();
  await openFromToolbar(page); await expectCalculatorStyle(page);
  const selected = requests.filter(url => url.includes(`/calc.${kind}`));
  expect(selected.length).toBe(2);
  if (kind === "js") {
    expect(new Set(selected).size).toBe(2);
    expect(requests.filter(url => url.includes("/calc.css")).length).toBe(1);
  } else expect(requests.filter(url => url.includes("/planner-ui.js")).length).toBe(1);
  expect(errors).toEqual([]);
});
