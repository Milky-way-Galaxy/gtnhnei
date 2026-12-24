import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { Repository, Recipe } from "../dist/repository.js";
import { RecipeCatalog } from "../recipe-data.js";
import { ebfRecipeHeat } from "../machine-model.js";

const manifest = JSON.parse(readFileSync(new URL("../data/manifest.json", import.meta.url)));
const entry = manifest.datasets.find(dataset => dataset.id === "gtnh-2.7.4");
const compressed = readFileSync(new URL("../" + entry.dataUrl, import.meta.url));
const bytes = gunzipSync(compressed);
const repo = Repository.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

test("the shipped 2.7.4 format-3 database loads with manifest counts", () => {
  assert.equal(repo.dataVersion, 3);
  assert.equal(repo.items.length, entry.items);
  assert.equal(repo.fluids.length, entry.fluids);
  assert.equal(repo.recipes.length, entry.recipes);
  assert.equal(repo.GetById("i:gregtech:gt.blockmachines:1000").name, "Electric Blast Furnace");
});

test("format-3 GtRecipe flags and EBF heat synthesize cleanroom/low_gravity/coil_heat metadata", () => {
  const counts = { cleanroom: 0, low_gravity: 0, coil_heat: 0 };
  let gtRecipes = 0;
  for (const ptr of repo.recipes) {
    const gt = repo.GetObject(ptr, Recipe).gtRecipe;
    if (!gt) continue;
    gtRecipes++;
    assert.equal(gt.circuitConflicts, 0);
    for (const meta of gt.metadata) {
      if (meta.key in counts) counts[meta.key]++;
      if (meta.key === "coil_heat") assert.equal(gt.specialValue, meta.value);
    }
  }
  assert.ok(gtRecipes > 100000);
  assert.deepEqual(counts, { cleanroom: 948, low_gravity: 5, coil_heat: 1194 });
});

test("EBF recipes on 2.7.4 expose verified coil heat to the machine model", () => {
  const catalog = new RecipeCatalog(repo, entry);
  const heated = [];
  for (const ptr of repo.recipes) {
    const raw = repo.GetObject(ptr, Recipe);
    const crafters = [...(raw.recipeType?.singleblocks || []), ...(raw.recipeType?.multiblocks || [])];
    if (!crafters.some(item => item?.id === "i:gregtech:gt.blockmachines:1000")) continue;
    const recipe = catalog.recipe(raw);
    if (recipe.metadata.some(meta => meta.key === "coil_heat")) heated.push(recipe);
  }
  // 1194 recipes carry heat text overall; 1111 are crafted by the plain
  // Electric Blast Furnace (the rest use other blast-furnace tiers, for
  // which ebfRecipeHeat correctly returns null by exact crafter check).
  assert.equal(heated.length, 1111);
  for (const recipe of heated.slice(0, 25)) assert.notEqual(ebfRecipeHeat(recipe), null);
});
