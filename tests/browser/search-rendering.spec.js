import { test, expect } from "@playwright/test";

test("grid and recipe rebuilds register zero per-slot listeners and keep right-click usage", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("gtnhnei_help_seen", "1");
    window.__perSlotListeners = 0;
    const original = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (...args) {
      if (this.classList?.contains("slot") || this.classList?.contains("neiSlot")) window.__perSlotListeners++;
      return original.apply(this, args);
    };
  });
  await page.goto("./");
  await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
  expect(await page.evaluate(() => window.__perSlotListeners)).toBe(0);
  await page.locator("#search").fill("pine plank");
  await expect(page.locator("#grid .slot")).toHaveCount(4);
  expect(await page.evaluate(() => window.__perSlotListeners)).toBe(0);
  await page.locator("#search").fill("i:minecraft:iron_ingot:0");
  await expect(page.locator("#grid .slot")).toHaveCount(1);
  await page.locator("#grid .slot").click({ button: "right" });
  await expect(page.locator("#status")).toContainText("Usage: Iron Ingot");
  await expect(page.locator("#recipePage .neiSlot").first()).toBeVisible();
  expect(await page.evaluate(() => window.__perSlotListeners)).toBe(0);
  expect(errors).toEqual([]);
});

test.describe("delegated touch controls", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 393, height: 844 } });
  test("double tap still opens usages", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("gtnhnei_help_seen", "1"));
    await page.goto("./");
    await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
    await page.locator("#search").fill("i:minecraft:iron_ingot:0");
    const slot = page.locator("#grid .slot").first();
    await expect(page.locator("#grid .slot")).toHaveCount(1);
    await expect(slot).toHaveAttribute("data-goods-id", "i:minecraft:iron_ingot:0");
    await slot.evaluate(element => {
      const rect = element.getBoundingClientRect();
      for (let tap = 0; tap < 2; tap++) {
        const touch = new Touch({ identifier: tap + 1, target: element, clientX: rect.left + 8, clientY: rect.top + 8 });
        element.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, cancelable: true, touches: [touch], changedTouches: [touch] }));
        element.dispatchEvent(new TouchEvent("touchend", { bubbles: true, cancelable: true, touches: [], changedTouches: [touch] }));
      }
    });
    await expect(page.locator("#status")).toContainText("Usage: Iron Ingot");
  });
});
