import { test, expect } from "@playwright/test";

test("staged item indexes and recipe snapshots are directly crawlable", async ({ request }) => {
  const index = await request.get("items/");
  expect(index.ok()).toBe(true);
  const html = await index.text();
  expect(html).toContain("GTNH Atlas item and fluid index");
  expect(html).toContain("42633 real items and fluids");
  expect(html).not.toContain("<script");
  const snapshotLink = html.match(/href="([^"]+)">Epichlorohydrin<\/a>/);
  expect(snapshotLink).not.toBeNull();
  const snapshot = await request.get(`items/${snapshotLink[1]}`);
  expect(snapshot.ok()).toBe(true);
  const recipe = await snapshot.text();
  expect(recipe).toContain("<h1>Epichlorohydrin</h1>");
  expect(recipe).toContain("Chemical Reactor");
  expect(recipe).toContain('rel="canonical" href="https://milky-way-galaxy.github.io/gtnhnei/?dataset=gtnh-2.8.0&amp;item=f%3Agregtech%3Aliquid_epichlorhydrin"');
  const letter = await request.get("items/e.html");
  expect(letter.ok()).toBe(true);
  expect(await letter.text()).toContain('href="../?dataset=gtnh-2.8.0&amp;item=f%3Agregtech%3Aliquid_epichlorhydrin"');
});
