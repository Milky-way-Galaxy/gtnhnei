import { test, expect } from "@playwright/test";
const mana = "i:Botania:storage:3";
test.beforeEach(async ({ page }) => { await page.addInitScript(() => localStorage.setItem("gtnhnei_help_seen", "1")); });
async function ready(page) {
  await page.goto(`./?dataset=gtnh-2.9.0&item=${encodeURIComponent(mana)}&view=usage`);
  await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
}
async function picker(page) {
  await page.locator("#toolMore").click(); await page.locator("#toolTheme").click();
  return page.getByRole("dialog", { name: "Theme", exact: true });
}

test("first visits default to NEI Classic", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "nei-classic");
});

test("themes switch real recipe surfaces without changing quantities, plans or exports and survive reload", async ({ page }, info) => {
  await ready(page);
  const recipeRows = () => page.locator("#recipePage .recipe").evaluateAll(cards => cards.map(card => ({ id: card.dataset.recipeId, amounts: [...card.querySelectorAll(".neiAmount")].map(el => el.textContent) })));
  const originalRows = await recipeRows();
  await page.locator("#planCurrentItem").click();
  await expect(page.locator("#gtnhCalcOverlay")).toBeVisible();
  const original = await page.evaluate(() => ({ state: window.GTNH_CALC.getState(), plan: window.GTNH_CALC.getPlan(), yaml: window.GTNH_CALC.exportYaml() }));
  await page.locator("#gtnhCalcClose").click();
  for (const [id, name] of [["graphite", "Graphite"], ["atlas-classic", "Atlas Classic"], ["nei-classic", "NEI Classic"]]) {
    const dialog = await picker(page);
    await dialog.getByRole("radio", { name, exact: true }).check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", id);
    await page.keyboard.press("Escape"); await expect(page.locator("#toolMore")).toBeFocused();
    expect(await recipeRows()).toEqual(originalRows);
    expect(await page.evaluate(() => ({ state: window.GTNH_CALC.getState(), plan: window.GTNH_CALC.getPlan(), yaml: window.GTNH_CALC.exportYaml() }))).toEqual(original);
    await page.screenshot({ path: info.outputPath(`recipes-${id}.png`) });
    if (id === "nei-classic") {
      const colors = await page.evaluate(() => {
        const picked = selector => getComputedStyle(document.querySelector(selector));
        return {
          panelVar: getComputedStyle(document.documentElement).getPropertyValue("--panel").trim(),
          app: picked(".app").backgroundColor,
          recipe: picked("#recipePage .recipe").backgroundColor,
          slot: picked("#recipePage .neiSlot").backgroundColor,
          gridSlot: picked("#grid .slot").backgroundColor,
          searchH: document.querySelector("#search").clientHeight,
          tip: getComputedStyle(document.getElementById("tip")).backgroundColor,
          buttonBg: picked("#toolMore").backgroundColor,
          buttonColor: picked("#toolMore").color,
          inputBg: picked("#search").backgroundColor,
          dialogColor: getComputedStyle(document.querySelector(".atlasDialog")).color,
          font: getComputedStyle(document.body).fontFamily,
          buttonShadow: picked("#toolMore").textShadow,
          disabledOpacity: getComputedStyle(document.querySelector("#navForward")).opacity
        };
      });
      expect(colors.panelVar).toBe("#c6c6c6");
      expect(colors.app).toBe("rgb(35, 38, 46)");
      expect(colors.recipe).toBe("rgb(198, 198, 198)");
      expect(colors.slot).toBe("rgb(139, 139, 139)");
      expect(colors.gridSlot).toBe("rgba(0, 0, 0, 0)");
      expect(colors.searchH).toBeLessThanOrEqual(40);
      expect(colors.tip).toBe("rgb(16, 0, 16)");
      expect(colors.buttonBg).toBe("rgb(111, 111, 111)");
      expect(colors.buttonColor).toBe("rgb(255, 255, 255)");
      expect(colors.inputBg).toBe("rgb(0, 0, 0)");
      expect(colors.dialogColor).toBe("rgb(27, 27, 27)");
      expect(colors.font).toContain("Minecraftia NEI");
      expect(colors.buttonShadow).toBe("none");
      expect(colors.disabledOpacity).toBe("0.8");
    }
  }
  await page.reload(); await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "nei-classic");
  await page.locator("#toolCalc").click(); await expect(page.locator("#gtnhCalcOverlay")).toBeVisible();
  expect(await page.evaluate(() => window.GTNH_CALC.getState())).toEqual(original.state);
  await page.locator("#gtnhCalcClose").click();
  await page.locator("#toolCalc").click(); await page.locator("#calcBuild").click();
  expect(await page.evaluate(() => window.GTNH_CALC.getPlan().knownEnergy)).toBe(600);
});

test("invalid saved themes recover and storage failure keeps a usable session theme", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("gtnh_atlas_theme_v1", "retired-theme"));
  await ready(page); await expect(page.locator("html")).toHaveAttribute("data-theme", "nei-classic");
  const result = await page.evaluate(() => {
    let message; try { window.GTNH_THEME.select("missing-theme"); } catch (error) { message = error.message; }
    Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Storage disabled", "SecurityError"); } });
    return { message, theme: window.GTNH_THEME.current };
  });
  expect(result).toEqual({ message: "Unknown Atlas theme.", theme: "nei-classic" });
  const dialog = await picker(page);
  await dialog.getByRole("radio", { name: "Atlas Classic", exact: true }).check();
  await expect(dialog.locator("#atlasThemeStatus")).toContainText("Applied for this tab");
  await page.keyboard.press("Escape");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "atlas-classic");
  await page.locator("#toolNei").click(); await expect(page.locator("#gtnhNeiDrop")).toBeVisible();
});

test("downloaded app themes work offline and keyboard selection stays in the theme dialog", async ({ page, context }) => {
  test.setTimeout(120000);
  await ready(page);
  await page.evaluate(async () => { const { saveOffline } = await import(window.GTNH_MODULE_URL("./offline.js")); await saveOffline(window.GTNH_DATASETS.active); window.GTNH_THEME.select("atlas-classic"); });
  await context.setOffline(true); await page.reload(); await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "atlas-classic");
  const dialog = await picker(page), current = dialog.getByRole("radio", { name: "Atlas Classic", exact: true });
  await expect(current).toBeFocused(); await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("radio", { name: "NEI Classic", exact: true })).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "nei-classic");
  await page.keyboard.press("Escape"); await expect(page.locator("#toolMore")).toBeFocused();
  await page.locator("#planCurrentItem").click(); await expect(page.locator("#gtnhCalcOverlay")).toBeVisible(); expect(await page.evaluate(() => window.GTNH_CALC.getPlan().knownEnergy)).toBe(600);
});
