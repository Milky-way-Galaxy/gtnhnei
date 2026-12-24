import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => { await page.addInitScript(() => localStorage.setItem("gtnhnei_help_seen", "1")); });

for (const [dataset, goodId, recipeId] of [
  ["gtnh-2.9.0", "i:GalacticraftCore:item.spaceship:1", "r:gtnh-atlas-supp:nasa-workbench:gs-t1-rocket-m1"],
  ["gtnh-2.8.0", "i:GalacticraftCore:item.spaceship:3", "r:gtnh-atlas-supp:nasa-workbench:gs-t1-rocket-m3"],
  ["gtnh-2.7.4", "i:GalacticraftCore:item.spaceship:1", "r:gtnh-atlas-supp:nasa-workbench:gs-t1-rocket-m1"]
]) {
  test(`${dataset} NASA Workbench supplemental recipe renders as a slot list`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`./?dataset=${dataset}&item=${encodeURIComponent(goodId)}&recipe=${encodeURIComponent(recipeId)}`);
    await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
    await expect(page.locator("#recipePage .recipe")).toHaveCount(1);
    await expect(page.locator("#recipePage .recipe")).toHaveAttribute("data-recipe-id", recipeId);
    await expect(page.locator(".recipeLinkNotice")).toContainText("Showing the linked recipe");
    await expect(page.locator("#machineTabs")).toContainText("NASA Workbench");
    // 18 bench inputs + copper chest (slot 21) + the rocket output slot.
    await expect(page.locator("#recipePage .neiSlotList .neiSlot")).toHaveCount(20);
    await page.locator("#recipePage .neiSlotList .neiSlot").first().click();
    await expect(page.locator("#recipeItemName")).toHaveText("Lander Tier 1");
    expect(errors).toEqual([]);
  });
}

test("item pages set title, description and canonical; grid restores defaults", async ({ page }) => {
  await page.goto(`./?item=${encodeURIComponent("i:minecraft:iron_ingot:0")}`);
  await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
  await expect(page.locator("#recipeItemName")).toHaveText("Iron Ingot");
  await expect(page).toHaveTitle(/Iron Ingot GTNH Recipes & Usages/);
  expect(await page.locator('meta[name="description"]').getAttribute("content")).toContain("Iron Ingot recipes and usages");
  const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
  expect(canonical).toContain("item=");
  expect(canonical).toContain("iron_ingot");
  await page.locator("#navBack").click();
  await expect(page).toHaveTitle(/GTNH NEI Recipe Search & Calculator/);
  expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toBe("https://milky-way-galaxy.github.io/gtnhnei/");
});
