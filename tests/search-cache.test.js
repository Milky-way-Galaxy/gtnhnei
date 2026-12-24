import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { Repository } from "../dist/repository.js";
import { SearchQuery } from "../dist/searchQuery.js";

test("lowercase matching keeps exact query semantics and accepts pre-lowercased text", () => {
  const query = new SearchQuery("Iron @Greg");
  assert.equal(query.mod, "greg");
  assert.equal(query.Match("Iron Ingot"), query.MatchLower("iron ingot"));
  assert.equal(query.MatchLower("iron ingot"), true);
  assert.equal(query.MatchLower(null), false);
  const modOnly = new SearchQuery("@gregtech");
  assert.equal(modOnly.Match("anything"), true);
});

test("repeated searches lowercase a real good only once", () => {
  const bytes = gunzipSync(readFileSync(new URL("../data/data.bin", import.meta.url)));
  const repository = Repository.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const iron = repository.GetById("i:minecraft:iron_ingot:0");
  let nameReads = 0;
  Object.defineProperty(iron, "name", { get() { nameReads++; return "Iron Ingot"; } });
  const query = new SearchQuery("iron");
  assert.equal(repository.IsObjectMatchingSearch(iron, query), true);
  assert.equal(repository.IsObjectMatchingSearch(iron, query), true);
  assert.equal(nameReads, 1);
});
