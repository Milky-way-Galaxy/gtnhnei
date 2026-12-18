import { test, expect } from "@playwright/test";
import { measureTextContrast } from "./contrast-helpers.js";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("gtnhnei_help_seen", "1"));
});

test("NEI search matches the real gray-framed inventory field without changing square item slots", async ({ page }, info) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("./");
  await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "nei-classic");
  if (await page.locator("#seoIntroClose").isVisible()) await page.locator("#seoIntroClose").click();
  const search = page.locator("#search");
  await search.scrollIntoViewIfNeeded();
  await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
  const initial = await search.evaluate(input => {
    const style = getComputedStyle(input), placeholder = getComputedStyle(input, "::placeholder");
    const first = document.querySelector("#grid .slot");
    return {
      background: style.backgroundColor,
      border: style.borderTopColor,
      borderWidth: style.borderTopWidth,
      radius: style.borderTopLeftRadius,
      height: input.offsetHeight,
      padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft],
      font: style.fontFamily,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
      outline: style.outlineStyle,
      color: style.color,
      placeholder: placeholder.color,
      placeholderOpacity: placeholder.opacity,
      columns: getComputedStyle(document.querySelector("#grid")).gridTemplateColumns,
      slot: first ? { width: first.getBoundingClientRect().width, height: first.getBoundingClientRect().height } : null
    };
  });
  expect(initial.background).toBe("rgb(0, 0, 0)");
  expect(initial.border).toBe("rgb(160, 160, 160)");
  expect(initial.borderWidth).toBe("2px");
  expect(initial.radius).toBe("0px");
  expect(initial.height).toBe(40);
  expect(initial.padding).toEqual(["0px", "10px", "0px", "10px"]);
  expect(initial.font).toContain("Minecraftia NEI");
  expect(initial.fontSize).toBe("16px");
  expect(initial.lineHeight).toBe("16px");
  expect(initial.outline).toBe("none");
  expect(initial.color).toBe("rgb(144, 144, 144)");
  expect(initial.placeholder).toBe("rgb(144, 144, 144)");
  expect(initial.placeholderOpacity).toBe("1");
  expect((await measureTextContrast(search, "::placeholder")).ratio).toBeGreaterThanOrEqual(4.5);
  expect(initial.slot.width).toBe(initial.slot.height);
  const expectedSlotSize = await page.evaluate(() => matchMedia("(max-width: 700px)").matches ? 44 : 38);
  expect(initial.slot.width).toBe(expectedSlotSize);

  await search.focus();
  const focused = await search.evaluate(input => ({
    border: getComputedStyle(input).borderTopColor,
    color: getComputedStyle(input).color,
    shadow: getComputedStyle(input).textShadow,
    placeholder: getComputedStyle(input, "::placeholder").color,
    placeholderShadow: getComputedStyle(input, "::placeholder").textShadow
  }));
  expect(focused.border).toBe("rgb(160, 160, 160)");
  expect(focused.color).toBe("rgb(224, 224, 224)");
  expect(focused.shadow).toContain("2px 2px");
  expect(focused.placeholder).toBe("rgba(0, 0, 0, 0)");
  expect(focused.placeholderShadow).toBe("none");

  await search.fill("iron");
  await expect(page.locator("#grid .slot").first()).toBeVisible();
  await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
  const filled = await search.evaluate(input => {
    const first = document.querySelector("#grid .slot");
    return {
      border: getComputedStyle(input).borderTopColor,
      color: getComputedStyle(input).color,
      columns: getComputedStyle(document.querySelector("#grid")).gridTemplateColumns,
      slot: { width: first.getBoundingClientRect().width, height: first.getBoundingClientRect().height }
    };
  });
  expect(filled.border).toBe("rgb(160, 160, 160)");
  expect(filled.color).toBe("rgb(144, 144, 144)");
  expect(filled.columns).toBe(initial.columns);
  expect(filled.slot.width).toBe(filled.slot.height);
  expect(filled.slot).toEqual(initial.slot);
  await search.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("nei-inventory-search.png") });
  expect(errors).toEqual([]);
});
