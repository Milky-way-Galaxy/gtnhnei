import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { Repository } from "../dist/repository.js";
import { RecipeCatalog } from "../recipe-data.js";

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const escapeHtml = value => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const appQuery = (dataset, good) => `dataset=${encodeURIComponent(dataset.id)}&item=${encodeURIComponent(good.id)}`;
const amountText = io => `${io.amount} ${io.unit}${io.probability < 1 ? ` expected (${io.probability * 100}% chance)` : ""}`;
const ioList = entries => entries.length ? `<ul>${entries.map(io => `<li>${escapeHtml(amountText(io))} × ${escapeHtml(io.name)} <code>${escapeHtml(io.id)}</code></li>`).join("")}</ul>` : "<p>None.</p>";
const layout = ({ title, description, canonical, body }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><link rel="canonical" href="${escapeHtml(canonical)}">
<style>body{max-width:1100px;margin:0 auto;padding:20px;background:#171819;color:#ececec;font:15px/1.5 system-ui,sans-serif}a{color:#edc77f}h1,h2,h3{line-height:1.25}nav ul,.index{columns:2}li{break-inside:avoid;margin:5px 0}.goods{columns:1}.good{overflow-wrap:anywhere}.meta,.note{color:#b4b7bb}.recipe{padding:12px;margin:14px 0;border:1px solid #45484c;background:#202224}.io{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}code{font-size:12px;overflow-wrap:anywhere;color:#d8d8d8}@media(min-width:700px){.goods{columns:2}}@media(max-width:600px){.io{grid-template-columns:1fr}body{padding:12px}}</style></head><body>${body}</body></html>\n`;
const pageBytes = async (target, path, html) => { const output = resolve(target, path); await mkdir(resolve(output, ".."), { recursive: true }); await writeFile(output, html); return Buffer.byteLength(html); };
const slugFor = good => {
  const base = (good.name || good.id).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64) || "item";
  return `${base}-${sha256(good.id).slice(0, 10)}.html`;
};
const curatedCategories = [
  { pattern: /circuit|microprocessor|processor|supercomputer|mainframe/i, limit: 20 },
  { pattern: /fusion|tokamak|plasma|superconductor/i, limit: 12 },
  { pattern: /rocket|spaceship|space station|moon buggy|astro miner/i, limit: 10 },
  { pattern: /electric blast furnace|implosion compressor|vacuum freezer|distillation tower|large chemical reactor|assembly line|precise assembler|research station/i, limit: 10 },
  { pattern: /^(?:uv|uhv|uev|uiv|umv).*(?:motor|pump|conveyor|piston|robot arm|emitter|sensor|field generator)/i, limit: 8 }
];
function curatedGoods(catalog) {
  const selected = new Map(), add = good => { if (good && !selected.has(good.id)) selected.set(good.id, good); };
  for (const id of ["i:minecraft:iron_ingot:0", "f:gregtech:liquid_epichlorhydrin", "i:gregtech:gt.metaitem.01:12393", "i:Botania:storage:3"]) add(catalog.repository.GetById(id));
  for (const raw of catalog.supplementalRecipes) for (const recipe of [catalog.recipe(raw)]) for (const output of recipe?.outputs || []) add(catalog.repository.GetById(output.id));
  for (const category of curatedCategories) {
    const candidates = catalog.goods.filter(good => category.pattern.test(good.name || "")).sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.id, b.id));
    for (const good of candidates.slice(0, category.limit)) { if (selected.size >= 100) break; add(good); }
    if (selected.size >= 100) break;
  }
  return [...selected.values()].slice(0, 100).sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.id, b.id));
}
function recipeHtml(title, recipes) {
  return `<section><h2>${title}</h2>${recipes.length ? recipes.map(recipe => `<article class="recipe"><h3>${escapeHtml(recipe.machine)}</h3><p class="meta"><code>${escapeHtml(recipe.id)}</code>${recipe.durationTicks !== null ? ` · ${recipe.durationTicks / 20} seconds` : ""}${recipe.eut !== null ? ` · ${recipe.eut} EU/t` : ""}</p><div class="io"><div><h4>Inputs</h4>${ioList(recipe.inputs)}</div><div><h4>Outputs</h4>${ioList(recipe.outputs)}</div></div></article>`).join("") : `<p class="note">No ${title.toLowerCase()} are exported for this item or fluid in this dataset.</p>`}</section>`;
}

export async function prerenderItems({ root, target, manifest, lastmod, siteOrigin = "https://milky-way-galaxy.github.io/gtnhnei/" }) {
  const dataset = manifest.datasets.find(entry => entry.available);
  if (!dataset) throw new Error("Prerender requires a verified available dataset.");
  const compressed = await readFile(resolve(root, dataset.dataUrl));
  if (sha256(compressed) !== dataset.sha256) throw new Error("Prerender database compressed checksum mismatch.");
  const bytes = gunzipSync(compressed);
  if (sha256(bytes) !== dataset.uncompressedSha256) throw new Error("Prerender database checksum mismatch.");
  const repository = Repository.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  if (repository.dataVersion !== dataset.format) throw new Error("Prerender binary format mismatch.");
  const catalog = new RecipeCatalog(repository, dataset);
  if (dataset.supplementalUrl) {
    const supplementalBytes = await readFile(resolve(root, dataset.supplementalUrl));
    if (sha256(supplementalBytes) !== dataset.supplementalSha256) throw new Error("Prerender supplemental checksum mismatch.");
    const payload = JSON.parse(supplementalBytes.toString("utf8"));
    if (payload.datasetId !== dataset.id || payload.schemaVersion !== 1 || payload.recipes.length !== dataset.supplementalRecipes) throw new Error("Prerender supplemental identity mismatch.");
    catalog.addSupplemental(payload);
    if (catalog.supplementalIssues.length) throw new Error(`Prerender supplemental resolution failed: ${catalog.supplementalIssues.join("; ")}`);
  }

  const goods = [...catalog.goods].sort((a, b) => collator.compare(a.name || a.id, b.name || b.id) || collator.compare(a.id, b.id));
  const groups = new Map();
  for (const good of goods) {
    const first = (good.name || good.id).charAt(0).toLowerCase();
    const letter = /[a-z]/.test(first) ? first : "0-9";
    if (!groups.has(letter)) groups.set(letter, []);
    groups.get(letter).push(good);
  }
  const snapshots = curatedGoods(catalog).map(good => ({ good, slug: slugFor(good) }));
  if (new Set(snapshots.map(entry => entry.slug)).size !== snapshots.length) throw new Error("Prerender slug collision.");
  const files = [], urls = [];
  let generatedBytes = 0;
  const emit = async (path, html, url) => { generatedBytes += await pageBytes(target, path, html); files.push(path); urls.push(url); };
  const origin = new URL(siteOrigin).href;

  for (const [letter, entries] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const path = `items/${letter}.html`;
    const body = `<nav><a href="index.html">All item indexes</a> · <a href="../">Open GTNH Atlas</a></nav><h1>GTNH items and fluids: ${escapeHtml(letter.toUpperCase())}</h1><p class="meta">${entries.length} entries in ${escapeHtml(dataset.label)}. These links open the interactive recipe catalog.</p><ul class="goods">${entries.map(good => `<li class="good"><a href="../?${appQuery(dataset, good).replaceAll("&", "&amp;")}">${escapeHtml(good.name || good.id)}</a> <code>${escapeHtml(good.id)}</code></li>`).join("")}</ul>`;
    await emit(path, layout({ title: `${letter.toUpperCase()} items and fluids — GTNH Atlas`, description: `${entries.length} GTNH item and fluid links for ${dataset.label}.`, canonical: `${origin}${path}`, body }), `${origin}${path}`);
  }
  for (const { good, slug } of snapshots) {
    const production = catalog.recipes(good, "production").slice(0, 3), usage = catalog.recipes(good, "consumption").slice(0, 3);
    const productionCount = good.production.length + catalog.supplementalRecipesFor(good, "Production").length;
    const usageCount = good.consumption.length + catalog.supplementalRecipesFor(good, "Usage").length;
    const canonical = `${origin}?${appQuery(dataset, good)}`;
    const body = `<nav><a href="index.html">All item indexes</a> · <a href="../?${appQuery(dataset, good).replaceAll("&", "&amp;")}">Open in GTNH Atlas</a></nav><h1>${escapeHtml(good.name || good.id)}</h1><p class="meta">${escapeHtml(good.mod || "Unknown mod")} · ${escapeHtml(dataset.label)} · <code>${escapeHtml(good.id)}</code></p><p>Recipe data comes from the verified ${escapeHtml(dataset.label)} export${dataset.supplementalUrl ? " and its verified NASA Workbench supplement" : ""}. The first three production and usage recipes are shown; the interactive catalog has the complete lists.</p>${recipeHtml(`Production recipes (${productionCount})`, production)}${recipeHtml(`Usage recipes (${usageCount})`, usage)}<p class="note">Recipe quantities are base batch values. Chance outputs are marked as expected values.</p>`;
    await emit(`items/${slug}`, layout({ title: `${good.name || good.id} recipes — GTNH Atlas`, description: `${good.name || good.id} from ${good.mod || "unknown mod"}: ${productionCount} production and ${usageCount} usage recipes in ${dataset.label}.`, canonical, body }), `${origin}items/${slug}`);
  }
  const indexBody = `<nav><a href="../">Open GTNH Atlas</a></nav><h1>GTNH Atlas item and fluid index</h1><p class="meta">${goods.length} real items and fluids from the verified ${escapeHtml(dataset.label)} recipe database. Every entry links to its interactive recipe and usage view.</p><ul class="index">${[...groups].sort(([a], [b]) => a.localeCompare(b)).map(([letter, entries]) => `<li><a href="${letter}.html">${letter.toUpperCase()}</a> — ${entries.length} entries</li>`).join("")}</ul><h2>Curated recipe snapshots</h2><p class="meta">${snapshots.length} progression and NASA Workbench items with static recipe summaries.</p><ul class="goods">${snapshots.map(({ good, slug }) => `<li><a href="${slug}">${escapeHtml(good.name || good.id)}</a> <code>${escapeHtml(good.id)}</code></li>`).join("")}</ul>`;
  await emit("items/index.html", layout({ title: "All GTNH items and fluids — GTNH Atlas", description: `${goods.length} crawlable GTNH item and fluid links in ${dataset.label}, plus curated recipe snapshots.`, canonical: `${origin}items/`, body: indexBody }), `${origin}items/`);
  return { dataset, goodsCount: goods.length, snapshotCount: snapshots.length, letterCount: groups.size, files, urls, bytes: generatedBytes, snapshots };
}
