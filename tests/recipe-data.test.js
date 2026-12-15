import assert from "node:assert/strict";
import { test } from "node:test";
import { RecipeCatalog } from "../recipe-data.js";
import { RecipeIoType } from "../dist/repository.js";

function catalog() {
  return new RecipeCatalog({ items: [], fluids: [], GetObject: () => null }, { id: "test-dataset" });
}

test("missing recipe objects degrade instead of crashing the catalog", () => {
  const cat = catalog();
  assert.equal(cat.recipe(null), null);
  assert.deepEqual(cat.recipes(null), []);
  assert.deepEqual(cat.recipes({}), []);
});

test("a recipe without machine metadata still catalogs its ingredients", () => {
  const cat = catalog();
  const recipe = cat.recipe({
    id: "r:test:0",
    items: [{ goods: null, amount: 2, probability: 1, slot: 0, type: RecipeIoType.ItemInput }],
    gtRecipe: null
  });
  assert.equal(recipe.machine, "Unknown Machine");
  assert.equal(recipe.shapeless, false);
  assert.deepEqual(recipe.crafters, []);
  assert.equal(recipe.inputs[0].id, "unknown");
  assert.equal(recipe.inputs[0].amount, 2);
});
