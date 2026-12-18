import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => { await page.addInitScript(() => localStorage.setItem("gtnhnei_help_seen", "1")); });

test("icons render from lazy atlas tiles with in-tile offsets, never the full sprite", async ({ page }) => {
  const errors = [];
  const atlasRequests = [];
  const tileRequests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (request.url().includes("/data/gtnh-2.9.0/atlas.webp")) atlasRequests.push(request.url());
    if (request.url().includes("/tile-")) tileRequests.push(request.url());
  });
  await page.goto("./?dataset=gtnh-2.9.0");
  await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
  const info = await page.evaluate(async () => {
    const good = window.GTNH_CATALOG.goods.find(entry => entry.iconId >= 8192 && entry.iconId < 16384);
    const el = document.createElement("span");
    el.className = "icon";
    document.body.appendChild(el);
    window.GTNHNEI_ICON_API.setIconByName(el, good.id);
    const style = getComputedStyle(el);
    const match = style.backgroundImage.match(/url\("?([^")]+)"?\)/);
    const img = new Image();
    img.src = match[1];
    await img.decode();
    return {
      iconId: good.iconId,
      bg: match[1],
      x: parseInt(style.backgroundPositionX, 10),
      y: parseInt(style.backgroundPositionY, 10),
      width: img.naturalWidth,
      height: img.naturalHeight
    };
  });
  expect(info.bg).toContain("tile-1-");
  const ix = info.iconId % 256, iy = Math.floor(info.iconId / 256);
  expect(info.x).toBe(-((ix % 32) * 32) + 0);
  expect(info.y).toBe(-((iy % 32) * 32) + 0);
  expect(info.width).toBe(1024);
  expect(info.height).toBe(1024);
  expect(atlasRequests).toEqual([]);
  await expect.poll(() => tileRequests.length, { timeout: 15000 }).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});
