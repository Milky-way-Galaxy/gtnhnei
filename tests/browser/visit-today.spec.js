import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => { await page.addInitScript(() => localStorage.setItem("gtnhnei_help_seen", "1")); });

test("homepage records visits today in the intro line", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
  await expect(page.locator("#visitToday")).toContainText("Visited today: 1");
  await page.reload();
  await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
  await expect(page.locator("#visitToday")).toContainText("Visited today: 2");
  await expect(page.locator("#visitToday")).toContainText("total visits on this device");
});

test("storage failure still shows a session visit count without page errors", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Storage disabled", "SecurityError"); } }));
  await page.goto("./");
  await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
  await expect(page.locator("#visitToday")).toContainText("Visited today: 1");
  expect(errors).toEqual([]);
});
