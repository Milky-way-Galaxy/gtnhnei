import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { stageSite } from "../tools/stage-site.js";

const staged = await stageSite(), result = staged.prerendered, target = staged.target;
const read = path => readFile(`${target}/${path}`, "utf8");

test("staging generates crawlable indexes for every real good and about 100 snapshots", async () => {
  assert.equal(result.goodsCount, 42633);
  assert.ok(result.snapshotCount >= 80 && result.snapshotCount <= 100);
  assert.ok(result.letterCount > 10);
  assert.equal(result.files.length, result.letterCount + result.snapshotCount + 1);
  let links = 0;
  for (const path of result.files.filter(file => /^items\/(?:[a-z]|0-9)\.html$/.test(file))) {
    const html = await read(path);
    assert.ok(!html.includes("<script"));
    links += (html.match(/<li class="good">/g) || []).length;
  }
  assert.equal(links, result.goodsCount);
  const index = await read("items/index.html");
  assert.match(index, /42,633|42633/);
  assert.ok(index.includes("Curated recipe snapshots"));
});

test("a real epichlorhydrin snapshot has exact identity, recipes and app canonical", async () => {
  const entry = result.snapshots.find(({ good }) => good.id === "f:gregtech:liquid_epichlorhydrin");
  assert.ok(entry);
  const html = await read(`items/${entry.slug}`);
  assert.ok(html.includes("<h1>Epichlorohydrin</h1>"));
  assert.ok(html.includes("Chemical Reactor"));
  assert.ok(html.includes('rel="canonical" href="https://milky-way-galaxy.github.io/gtnhnei/?dataset=gtnh-2.8.0&amp;item=f%3Agregtech%3Aliquid_epichlorhydrin"'));
  assert.ok(html.includes('href="../?dataset=gtnh-2.8.0&amp;item=f%3Agregtech%3Aliquid_epichlorhydrin"'));
  assert.ok(!html.includes("<script"));
  assert.ok(!html.includes("undefined") && !html.includes("[object Object]"));
});

test("NASA supplemental snapshots contain the verified Workbench construction recipes", async () => {
  let found = false;
  for (const { slug } of result.snapshots) {
    const html = await read(`items/${slug}`);
    if (!html.includes("r:gtnh-atlas-supp:nasa-workbench:")) continue;
    assert.ok(html.includes("NASA Workbench"));
    assert.ok(html.includes("Production recipes"));
    found = true;
    break;
  }
  assert.ok(found, "No NASA Workbench snapshot was generated");
});

test("deploy-fresh sitemaps include the homepage, every generated page and no app-query duplicates", async () => {
  const xml = await read("sitemap.xml"), text = await read("sitemap.txt"), index = await read("sitemap_index.xml");
  assert.equal((xml.match(/<url>/g) || []).length, result.urls.length + 1);
  assert.equal(text.trim().split("\n").length, result.urls.length + 1);
  assert.ok(xml.includes("<loc>https://milky-way-galaxy.github.io/gtnhnei/items/</loc>"));
  for (const { slug } of result.snapshots) assert.ok(xml.includes(`<loc>https://milky-way-galaxy.github.io/gtnhnei/items/${slug}</loc>`));
  assert.ok(!xml.includes("?dataset="));
  const lastmod = new Date().toISOString().slice(0, 10);
  assert.ok(xml.includes(`<lastmod>${lastmod}</lastmod>`));
  assert.ok(index.includes(`<lastmod>${lastmod}</lastmod>`));
});
