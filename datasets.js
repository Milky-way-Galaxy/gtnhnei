import { SUPPORTED_DATA_VERSIONS } from "./dist/repository.js";

export const DATASET_STORAGE_KEY = "gtnh_atlas_dataset_v1";
export function validateManifest(manifest) {
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.datasets) || !manifest.datasets.length) throw new Error("Unsupported recipe dataset manifest.");
  const ids = new Set();
  for (const dataset of manifest.datasets) {
    if (!/^[a-z0-9][a-z0-9.-]+$/.test(dataset.id) || ids.has(dataset.id)) throw new Error("Duplicate or invalid dataset ID.");
    ids.add(dataset.id);
    if (dataset.available && (!SUPPORTED_DATA_VERSIONS.includes(dataset.format) || !/^[a-f0-9]{64}$/.test(dataset.sha256 || "") || !/^[a-f0-9]{64}$/.test(dataset.uncompressedSha256 || "") ||
      !dataset.packVersion || !/^[a-f0-9]{40}$/.test(dataset.sourceRevision || "") || !dataset.source || !dataset.dataUrl || !dataset.atlasUrl)) throw new Error(`Dataset ${dataset.id} lacks verified provenance, supported format, or checksums.`);
    if (dataset.available && dataset.supplementalUrl && (!/^[a-f0-9]{64}$/.test(dataset.supplementalSha256 || "") || !Number.isInteger(dataset.supplementalRecipes) || dataset.supplementalRecipes < 1)) throw new Error(`Dataset ${dataset.id} lacks verified supplemental provenance.`);
    if (dataset.available && dataset.atlasTiles) {
      const tiles = dataset.atlasTiles, expected = Number.isInteger(tiles.cols) && Number.isInteger(tiles.rows) ? tiles.cols * tiles.rows : -1;
      if (!Number.isInteger(tiles.tileSize) || tiles.tileSize < 32 || tiles.tileSize % 32 !== 0 || expected < 1 || !Array.isArray(tiles.tiles) || tiles.tiles.length !== expected ||
        tiles.tiles.some(tile => !tile?.url || !/^[a-f0-9]{64}$/.test(tile.sha256 || "") || !Number.isInteger(tile.width) || !Number.isInteger(tile.height) || tile.width < 1 || tile.height < 1 || tile.width > tiles.tileSize || tile.height > tiles.tileSize)) throw new Error(`Dataset ${dataset.id} lacks verified atlas tile provenance.`);
    }
    if (dataset.available && [dataset.dataUrl, dataset.atlasUrl, dataset.supplementalUrl, ...(Array.isArray(dataset.atlasTiles?.tiles) ? dataset.atlasTiles.tiles.map(tile => tile?.url) : [])].filter(Boolean).some(path => /^(?:\/|[a-z]+:)|\.\./i.test(path))) throw new Error("Datasets must use local relative asset paths.");
  }
  if (!manifest.datasets.some(dataset => dataset.id === manifest.default && dataset.available)) throw new Error("The default recipe dataset is unavailable.");
  return manifest;
}
export function selectDataset(manifest, selection) {
  const dataset = manifest.datasets.find(entry => entry.id === (selection || manifest.default));
  if (!dataset) throw new Error("Unknown recipe dataset. Use the bundled dataset to recover.");
  if (!dataset.available) throw new Error(`${dataset.label} is unavailable: ${dataset.reason}`);
  return dataset;
}
export async function loadDatasetSelection() {
  const response = await fetch("data/manifest.json", { cache: "no-cache" });
  if (!response.ok) throw new Error(`Recipe dataset manifest could not load (HTTP ${response.status}).`);
  const manifest = validateManifest(await response.json());
  let stored; try { stored = localStorage.getItem(DATASET_STORAGE_KEY); } catch { /* Session-only selection remains possible. */ }
  const selected = new URLSearchParams(location.search).get("dataset") || stored;
  const dataset = selectDataset(manifest, selected);
  window.GTNH_DATASETS = { manifest, active: dataset,
    select(id) {
      selectDataset(manifest, id);
      try { localStorage.setItem(DATASET_STORAGE_KEY, id); } catch { /* URL preserves selection. */ }
      const url = new URL(location.href); url.searchParams.set("dataset", id); location.assign(url);
    }
  };
  if (!dataset.atlasTiles) document.documentElement.style.setProperty("--atlas-image", `url("${dataset.atlasUrl}?sha=${dataset.atlasSha256}")`);
  window.dispatchEvent(new Event("gtnh-dataset-selected"));
  return dataset;
}
export function atlasTileForIcon(dataset, iconId) {
  const tiles = dataset?.atlasTiles;
  if (!tiles || !Number.isInteger(iconId) || iconId < 0) return null;
  const iconsPerTile = tiles.tileSize / 32;
  const gridCols = (tiles.atlasWidth || 8192) / 32;
  const ix = iconId % gridCols, iy = Math.floor(iconId / gridCols);
  const tileCol = Math.floor(ix / iconsPerTile), tileRow = Math.floor(iy / iconsPerTile);
  const tile = tiles.tiles[tileRow * tiles.cols + tileCol];
  if (!tile) return null;
  return { url: tile.url, sha256: tile.sha256, x: (ix % iconsPerTile) * 32, y: (iy % iconsPerTile) * 32 };
}
export async function loadSupplemental(dataset, { signal } = {}) {
  if (!dataset.supplementalUrl) return null;
  const response = await fetch(dataset.supplementalUrl, { signal });
  if (!response.ok) throw new Error(`Supplemental recipe data could not load (HTTP ${response.status}).`);
  const buffer = await response.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const hash = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
  if (hash !== dataset.supplementalSha256) throw new Error("Supplemental recipe data checksum does not match the selected version.");
  const payload = JSON.parse(new TextDecoder().decode(buffer));
  if (payload?.datasetId !== dataset.id || payload?.schemaVersion !== 1 || !Array.isArray(payload.recipes) || payload.recipes.length !== dataset.supplementalRecipes) throw new Error("Supplemental recipe data does not match the selected version.");
  return payload;
}
export async function verifyDatasetBuffer(buffer, dataset) {
  const format = new DataView(buffer).getInt32(0, true);
  if (format !== dataset.format) throw new Error(`Unsupported data version: ${format} (Required: ${dataset.format}).`);
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const hash = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
  if (hash !== dataset.uncompressedSha256) throw new Error("Recipe database checksum does not match the selected version. Retry loading or restore the correct dataset files.");
}
