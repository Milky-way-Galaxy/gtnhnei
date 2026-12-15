import { Item, Fluid, OreDict, Recipe, RecipeIoType } from "./dist/repository.js";

export const compactName = value => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const tierName = voltage => ["ULV", "LV", "MV", "HV", "EV", "IV", "LuV", "ZPM", "UV", "UHV", "UEV", "UIV", "UMV", "UXV", "MAX"]
  [Math.min(14, Math.max(0, Math.ceil(Math.log(Math.max(8, voltage) / 8) / Math.log(4))))];

// A calculation never obtains numbers from HTML, translated names, or YAML.
export class RecipeCatalog {
  constructor(repository, dataset = { id: "legacy", label: "Bundled data (version unverified)" }, { deferIndexes = false } = {}) {
    this.repository = repository;
    this.dataset = dataset;
    this.goods = [...repository.items].map(ptr => repository.GetObject(ptr, Item)).filter(Boolean)
      .concat([...repository.fluids].map(ptr => repository.GetObject(ptr, Fluid)).filter(Boolean));
    this.byName = new Map();
    this.byCompact = new Map();
    this.recipeCache = new Map();
    this.supplementalByGood = new Map();
    this.supplementalIssues = [];
    this.supplementalRecipes = [];
    if (!deferIndexes) for (const good of this.goods) this.indexGood(good);
  }
  indexGood(good) {
      if (!good) return;
      const name = (good.name || good.id).toLowerCase();
      const matches = this.byName.get(name) || [];
      matches.push(good);
      this.byName.set(name, matches);
      if (!this.byCompact.has(compactName(name))) this.byCompact.set(compactName(name), good);
  }
  static async build(repository, dataset, yieldControl, { supplemental = null } = {}) {
    const catalog = new RecipeCatalog(repository, dataset, { deferIndexes: true });
    for (let offset = 0; offset < catalog.goods.length; offset += 2000) {
      for (const good of catalog.goods.slice(offset, offset + 2000)) catalog.indexGood(good);
      await yieldControl();
    }
    if (supplemental) catalog.addSupplemental(supplemental);
    return catalog;
  }
  describe(good) {
    if (!good) return { id: "unknown", name: "unknown", type: "item", unit: "items", iconId: null, mod: "", stackSize: null };
    return { id: good.id, name: good.name || good.id, type: good instanceof Fluid ? "fluid" : good instanceof OreDict ? "ore" : "item",
      unit: good instanceof Fluid ? "L" : "items", iconId: good.iconId ?? null, mod: good.mod ?? "",
      stackSize: good instanceof Item ? good.stackSize : null,
      alternatives: good instanceof OreDict ? (good.items || []).map(item => ({ id: item?.id, name: item?.name })).filter(entry => entry.id) : undefined };
  }
  matches(query) { return this.byName.get(String(query).trim().toLowerCase()) || []; }
  resolve(query) {
    const raw = String(query || "").trim();
    const byId = /^(?:[ifo]:)/.test(raw) ? this.repository.GetById(raw) : null;
    if (byId && !(byId instanceof Recipe)) return byId;
    const matches = this.matches(raw);
    return matches.length === 1 ? matches[0] : null;
  }
  findCompatible(query) {
    return this.resolve(query) || this.matches(query)[0] || this.byCompact.get(compactName(query)) ||
      this.goods.find(good => (good.name || "").toLowerCase().includes(String(query).toLowerCase()));
  }
  _suppIndex(id, key) {
    let entry = this.supplementalByGood.get(id);
    if (!entry) { entry = { production: [], consumption: [] }; this.supplementalByGood.set(id, entry); }
    return entry[key];
  }
  addSupplemental(payload) {
    for (const entry of payload?.recipes || []) {
      try {
        if (!entry?.id || typeof entry.id !== "string") throw new Error("missing recipe id");
        if (this.repository.GetById(entry.id)) throw new Error("already present in the binary dataset");
        const convert = (io, type) => {
          const goods = this.repository.GetById(io?.good);
          if (!goods) throw new Error(`unresolvable good ${io?.good}`);
          const amount = Number(io.amount ?? 1);
          if (!Number.isFinite(amount) || amount < 0) throw new Error(`invalid amount for ${io.good}`);
          return { type, goods, slot: io.slot ?? 0, amount, probability: 1 };
        };
        const inputs = (entry.inputs || []).map(io => {
          const goods = this.repository.GetById(io?.good);
          const type = goods instanceof Fluid ? RecipeIoType.FluidInput : goods instanceof OreDict ? RecipeIoType.OreDictInput : RecipeIoType.ItemInput;
          return convert(io, type);
        });
        const outputs = (entry.outputs || []).map(io => {
          const goods = this.repository.GetById(io?.good);
          if (goods instanceof OreDict) throw new Error(`invalid output ${io.good}`);
          return convert(io, goods instanceof Fluid ? RecipeIoType.FluidOutput : RecipeIoType.ItemOutput);
        });
        if (!inputs.length || !outputs.length) throw new Error("recipe needs inputs and outputs");
        const raw = { id: entry.id, items: [...inputs, ...outputs],
          recipeType: { name: entry.machine || "NASA Workbench", dimensions: entry.dimensions ?? null, shapeless: !!entry.shapeless, singleblocks: [], multiblocks: [], defaultCrafter: null },
          gtRecipe: entry.gtRecipe ?? null };
        for (const io of outputs) this._suppIndex(io.goods.id, "production").push(raw);
        for (const io of inputs) this._suppIndex(io.goods.id, "consumption").push(raw);
        this.supplementalRecipes.push(raw);
      } catch (error) {
        this.supplementalIssues.push(`${entry?.id || "<missing id>"}: ${error.message}`);
      }
    }
  }
  supplementalRecipesFor(obj, mode) {
    const key = mode === "Usage" ? "consumption" : "production";
    return [...(this.supplementalByGood.get(obj?.id)?.[key] || [])];
  }
  recipes(good, mode = "production") {
    const base = [...(good?.[mode] || [])].map(ptr => this.recipe(this.repository.GetObject(ptr, Recipe))).filter(Boolean);
    const extra = (this.supplementalByGood.get(good?.id)?.[mode] || []).map(raw => this.recipe(raw)).filter(Boolean);
    return [...base, ...extra];
  }
  recipe(raw) {
    if (!raw) return null;
    if (this.recipeCache.has(raw.id)) return this.recipeCache.get(raw.id);
    const inputs = [], outputs = [];
    for (const io of raw.items || []) {
      const entry = { ...this.describe(io.goods), amount: io.amount, probability: io.probability, slot: io.slot };
      ([RecipeIoType.ItemOutput, RecipeIoType.FluidOutput].includes(io.type) ? outputs : inputs).push(entry);
    }
    const gt = raw.gtRecipe;
    const recipe = { id: raw.id, datasetId: this.dataset.id, machine: raw.recipeType?.name ?? "Unknown Machine", shapeless: raw.recipeType?.shapeless ?? false,
      durationTicks: gt?.durationTicks > 0 ? gt.durationTicks : null,
      voltage: gt ? gt.voltage : null, amperage: gt ? gt.amperage : null,
      eut: gt && gt.voltage >= 0 && gt.amperage > 0 ? gt.voltage * gt.amperage : null,
      tier: gt ? tierName(gt.voltage) : null, circuitConflicts: gt?.circuitConflicts ?? null, specialValue: gt?.specialValue ?? null, inputs, outputs,
      crafters: [...(raw.recipeType?.singleblocks || []), ...(raw.recipeType?.multiblocks || [])].filter(Boolean).map(good => ({ id: good?.id, name: good?.name ?? good?.id })),
      metadata: gt ? (gt.metadata || []).map(value => ({ key: value.key, value: value.value })) : [] };
    this.recipeCache.set(raw.id, recipe);
    return recipe;
  }
}
