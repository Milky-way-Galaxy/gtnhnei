import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { Repository } from "../dist/repository.js";
import { RecipeCatalog } from "../recipe-data.js";

const manifest = JSON.parse(readFileSync(new URL("../data/manifest.json", import.meta.url)));
const available = manifest.datasets.filter(entry => entry.available);

function loadCatalog(entry) {
  const compressed = readFileSync(new URL("../" + entry.dataUrl, import.meta.url));
  const bytes = gunzipSync(compressed);
  const repo = Repository.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const payload = JSON.parse(readFileSync(new URL("../" + entry.supplementalUrl, import.meta.url), "utf8"));
  const catalog = new RecipeCatalog(repo, entry);
  return { repo, catalog, payload };
}

test("shipped NASA Workbench supplemental recipes resolve cleanly in both datasets", () => {
  for (const entry of available) {
    const { repo, catalog, payload } = loadCatalog(entry);
    catalog.addSupplemental(payload);
    assert.deepEqual(catalog.supplementalIssues, [], `${entry.id} supplemental issues`);
    assert.equal(catalog.supplementalRecipes.length, 40);
    assert.equal(catalog.supplementalRecipes.length, entry.supplementalRecipes);

    const tier1 = repo.GetById("i:GalacticraftCore:item.spaceship:1");
    const tier1Recipes = catalog.recipes(tier1);
    const supp = tier1Recipes.find(recipe => recipe.id === "r:gtnh-atlas-supp:nasa-workbench:gs-t1-rocket-m1");
    assert.ok(supp, `${entry.id} tier1 chest variant missing`);
    assert.equal(supp.machine, "NASA Workbench");
    assert.equal(supp.durationTicks, null);
    assert.equal(supp.inputs.length, 19);
    const plates = supp.inputs.filter(io => io.id === "i:GalacticraftCore:item.heavyPlating:0");
    assert.equal(plates.reduce((sum, io) => sum + io.amount, 0), 8);
    const chest = supp.inputs.find(io => io.slot === 21);
    assert.equal(chest.id, "i:IronChest:BlockIronChest:3");

    const tier1m0 = tier1Recipes.find(recipe => recipe.id === "r:gtnh-atlas-supp:nasa-workbench:gs-t1-rocket-m0");
    assert.equal(tier1m0, undefined);
    const plain = repo.GetById("i:GalacticraftCore:item.spaceship:0");
    assert.ok(catalog.recipes(plain).some(recipe => recipe.id === "r:gtnh-atlas-supp:nasa-workbench:gs-t1-rocket-m0"));

    const lander = repo.GetById("i:GalaxySpace:item.ModuleLander:0");
    const landerUses = catalog.recipes(lander, "consumption");
    assert.equal(landerUses.filter(recipe => recipe.id.includes("gs-t1-rocket")).length, 4);

    const buggy = catalog.recipes(repo.GetById("i:GalacticraftCore:item.buggy:1"));
    assert.ok(buggy.some(recipe => recipe.id === "r:gtnh-atlas-supp:nasa-workbench:buggy-m1"));
    const astro = catalog.recipes(repo.GetById("i:GalacticraftMars:item.itemAstroMiner:0"));
    assert.ok(astro.some(recipe => recipe.id === "r:gtnh-atlas-supp:nasa-workbench:astro-miner"));
    assert.equal(catalog.supplementalRecipesFor(tier1, "Production").length, 1);
  }
});

test("an unresolvable supplemental entry is skipped with an issue, not a crash", () => {
  const entry = available[0];
  const { catalog, payload } = loadCatalog(entry);
  const mutated = structuredClone(payload);
  mutated.recipes[0].inputs[0].good = "i:missing:nope:0";
  catalog.addSupplemental(mutated);
  assert.equal(catalog.supplementalRecipes.length, 39);
  assert.equal(catalog.supplementalIssues.length, 1);
  assert.match(catalog.supplementalIssues[0], /unresolvable good/);
});
