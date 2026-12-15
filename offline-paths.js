export const ICON_CACHE = "gtnh-atlas-offline-icons-v1";
export const SHELL_PREFIX = "gtnh-atlas-shell-";
export function iconCacheKey(dataset, base) {
  const url = new URL(dataset.atlasUrl, base);
  url.search = `atlas=${dataset.atlasSha256}`; url.hash = "";
  return url.href;
}
export function atlasTileCacheKey(tile, base) {
  const url = new URL(tile.url, base);
  url.search = `atlas=${tile.sha256}`; url.hash = "";
  return url.href;
}
