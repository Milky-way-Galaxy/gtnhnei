import { test, expect } from "@playwright/test";
test.use({ hasTouch: true, isMobile: true, viewport: { width: 393, height: 844 } });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("gtnhnei_help_seen", "1");
    window.__copies = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async text => { window.__copies.push(text); } }
    });
  });
});

test("mobile long-press copies the exact name instead of opening usages", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("./?dataset=gtnh-2.9.0");
  await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
  await page.locator("#search").fill("i:minecraft:iron_ingot:0");
  await expect(page.locator("#grid .slot")).toHaveCount(1);
  const slot = page.locator("#grid .slot").first();
  const point = await slot.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    const touch = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
    el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, cancelable: true, touches: [touch], changedTouches: [touch] }));
    el.dispatchEvent(new PointerEvent("contextmenu", { bubbles: true, cancelable: true, pointerType: "touch", clientX: x, clientY: y }));
    return { x, y };
  });
  await page.waitForTimeout(850);
  await slot.evaluate((el, pt) => {
    const touch = new Touch({ identifier: 1, target: el, clientX: pt.x, clientY: pt.y });
    el.dispatchEvent(new TouchEvent("touchend", { bubbles: true, cancelable: true, touches: [], changedTouches: [touch] }));
  }, point);
  await expect.poll(() => page.evaluate(() => window.__copies)).toEqual(["Iron Ingot"]);
  await expect(page.locator("#grid")).toBeVisible();
  expect(errors).toEqual([]);
});

test("recipe page menu copies the exact name", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`./?dataset=gtnh-2.9.0&item=${encodeURIComponent("i:minecraft:iron_ingot:0")}`);
  await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
  await expect(page.locator("#recipeItemName")).toHaveText("Iron Ingot");
  await page.locator("#recipeMoreActions").click();
  await page.locator("#copyCurrentItemName").click();
  await expect.poll(() => page.evaluate(() => window.__copies)).toEqual(["Iron Ingot"]);
  expect(errors).toEqual([]);
});
