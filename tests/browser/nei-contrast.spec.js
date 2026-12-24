import { test, expect } from "@playwright/test";
import { measureTextContrast } from "./contrast-helpers.js";

const mana = "i:Botania:storage:3";
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("gtnhnei_help_seen", "1"));
});
async function ready(page, suffix = "") {
  await page.goto(`./${suffix}`);
  await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
  await page.evaluate(async () => { await document.fonts.ready; });
  expect(await page.evaluate(() => document.fonts.check('14px "Minecraftia NEI"'))).toBe(true);
}
async function readable(locator, threshold = 4.5) {
  await expect(locator.first()).toBeVisible();
  const result = await measureTextContrast(locator.first());
  expect(result.ratio, `${JSON.stringify(result)} at ${locator}`).toBeGreaterThanOrEqual(threshold);
  return result;
}

test("NEI intro, recipe header, cards and toast use readable light-surface aliases", async ({ page }, info) => {
  await ready(page, `?dataset=gtnh-2.9.0&item=${encodeURIComponent(mana)}&view=usage`);
  await readable(page.locator("#seoIntro h1"));
  await readable(page.locator("#seoIntro p").first());
  await readable(page.locator("#visitToday"));
  await readable(page.locator("#recipeItemName"));
  await readable(page.locator("#breadcrumb"));
  await readable(page.locator("#planCurrentItem"));
  await readable(page.locator("#recipePage .recipeTitle").first());
  const arrow = await readable(page.locator("#recipePage .neiArrow").first(), 3);
  expect(arrow.textShadow).toBe("none");
  await page.screenshot({ path: info.outputPath("nei-light-recipe.png") });
  await page.evaluate(async () => {
    const { notify } = await import(window.GTNH_MODULE_URL("./ui-dialog.js"));
    notify("Copied item name");
  });
  await readable(page.locator("#atlasNotice"));
});

test("NEI help, version menu, theme picker, calculator and item picker preserve light and dark islands", async ({ page }, info) => {
  test.setTimeout(90000);
  await ready(page);
  if (await page.locator("#seoIntroClose").isVisible()) await page.locator("#seoIntroClose").click();
  await page.locator("#toolMore").click(); await page.locator("#toolHelp").click();
  await readable(page.locator("#gtnhHelpOverlay .atlasDialogHead h2"));
  await readable(page.locator("#gtnhHelpOverlay .atlasDialogHead p"));
  await readable(page.locator("#gtnhHelpOverlay .atlasHelpGrid p").first());
  await readable(page.locator("#gtnhHelpOverlay .atlasMuted"));
  await readable(page.locator("#gtnhHelpOverlay kbd").first());
  await readable(page.locator("#gtnhHelpOverlay .helpPreference"));
  await page.screenshot({ path: info.outputPath("nei-help-readable.png") });
  await page.keyboard.press("Escape");

  await page.locator("#toolNei").click();
  await readable(page.locator("#gtnhNeiDrop .atlasVersionOption small").first());
  await readable(page.locator("#gtnhNeiDrop a[role=menuitem]"));
  await page.screenshot({ path: info.outputPath("nei-version-menu.png") });
  await page.keyboard.press("Escape");

  await page.locator("#toolMore").click(); await page.locator("#toolTheme").click();
  await readable(page.locator("#atlasThemeDialog .themeOption small").first());
  await readable(page.locator("#atlasThemeDialog .themeOption:has(input:checked) small"));
  await page.keyboard.press("Escape");

  await page.locator("#toolCalc").click();
  await readable(page.locator("#gtnhCalcOverlay .gtnhCalcHead h2"));
  await readable(page.locator("#gtnhCalcOverlay .gtnhCalcTabs button.active"));
  await readable(page.locator("#plannerStatus"));
  await readable(page.locator("#gtnhCalcOverlay .gtnhCalcCol > h3").first());
  await readable(page.locator("#calculatorChooseGood"));
  await readable(page.locator("#calcBuild"));
  await page.screenshot({ path: info.outputPath("nei-calculator-islands.png") });

  await page.locator("#calculatorChooseGood").click();
  await readable(page.locator("#itemPickerDialog .pickerSearchBar label"));
  await readable(page.locator("#itemPickerDialog .pickerGood b").first());
  await readable(page.locator("#itemPickerDialog .pickerGood small").first());
  await page.screenshot({ path: info.outputPath("nei-picker-readable.png") });
  await page.keyboard.press("Escape");
  await page.locator('[data-calc-tab="code"]').click();
  const code = await readable(page.locator("#calcCodeOut"));
  expect(code.fontFamily).toContain("Minecraftia NEI");
});

test("NEI feedback, comparison dialog, feedback toast and empty results stay readable", async ({ page }) => {
  test.setTimeout(90000);
  await ready(page, `?dataset=gtnh-2.9.0&item=${encodeURIComponent(mana)}&view=usage`);
  if (await page.locator("#seoIntroClose").isVisible()) await page.locator("#seoIntroClose").click();
  await page.locator("#toolMore").click(); await page.locator("#gtfbOpen").click();
  await readable(page.locator("#gtfbOverlay .gtfbHead h2"));
  await readable(page.locator("#gtfbOverlay .gtfbHead p"));
  await readable(page.locator("#gtfbOverlay .gtfbField label").first());
  const preview = await readable(page.locator("#gtfbOverlay .gtfbPreview").first());
  expect(preview.fontFamily).toContain("Minecraftia NEI");
  await page.locator('#gtfbOverlay [data-act="copyBug"]').click();
  await readable(page.locator("#gtfbOverlay .gtfbToast"));
  await page.keyboard.press("Escape");

  await page.locator("#recipeMoreActions").click(); await page.locator("#compareCurrentItem").click();
  await readable(page.locator("#versionCompareDialog h2"));
  await readable(page.locator("#versionCompareDialog > p").first());
  await readable(page.locator("#versionCompareDialog label"));
  await readable(page.locator("#versionCompareDataset"));
  await page.keyboard.press("Escape");

  await page.locator("#search").fill("no-item-can-have-this-exact-name-42");
  await readable(page.locator("#grid .empty"));
});

test("NEI boot loader has readable title and progress text before the database arrives", async ({ page }) => {
  let releaseDatabase;
  const databaseGate = new Promise(resolve => { releaseDatabase = resolve; });
  await page.route(/\/data\/gtnh-2\.8\.0\/data\.bin(?:\?|$)/, async route => {
    await databaseGate;
    await route.continue();
  });
  const navigation = page.goto("./");
  await expect(page.locator("#bootLoader")).toBeVisible();
  await readable(page.locator("#bootLoader .bootTitle"));
  await readable(page.locator("#bootLoader .bootMsg"));
  releaseDatabase();
  await navigation;
  await expect(page.locator('#bootLoader[data-state="ready"]')).toBeAttached();
});
