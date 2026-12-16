#!/usr/bin/env python3
"""Generate NASA Workbench supplemental recipe data for GTNH Atlas.

The upstream NESQL exporter has no Galacticraft/GalaxySpace handler, so the
published gtnh-data snapshots contain no NASA Workbench recipe type. The
bench recipes live in two public sources of truth:

* GalaxySpace `RocketRecipes` (T1-T8 rockets) — only shipped as a compiled
  class in the dev jar, so this tool downloads the pinned jar, verifies its
  SHA-256, and decompiles the class with CFR (needs a JDK).
* NHCoreMod `ScriptGalacticraft.java` (buggy / cargo / astro miner) —
  downloaded raw at the 2.8.0 and 2.9.0 pack tags; the bench registrations
  must be identical between the two eras (asserted below).

Every item expression is resolved to a real Atlas good id by matching
(mod, internalName, damage) — or exact display name for the two GregTech
unificator products — against the goods parsed out of this repo's own
data.bin files. Generation fails loudly if anything is unresolved or
ambiguous. Run: python3 tools/generate-nasa-supplemental.py [--check]
"""
import array
import hashlib
import io
import json
import re
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

GS_VERSION = "1.1.144-GTNH"
GS_JAR_URL = (
    "https://nexus.gtnewhorizons.com/repository/releases/com/github/GTNewHorizons/"
    f"Galaxy-Space-GTNH/{GS_VERSION}/Galaxy-Space-GTNH-{GS_VERSION}-dev.jar"
)
GS_JAR_SHA256 = "e2c5d87f2b2c28f5bf2e2af7cd3e81506d94278773f5f5e2dd99c5fdf29af3dd"
ROCKET_RECIPES_CLASS_SHA256 = "38b67a85c5425c232048e3a7c2672bb9ff5f98389cb97740d787fced2f339662"
CFR_URL = "https://repo1.maven.org/maven2/org/benf/cfr/0.152/cfr-0.152.jar"
CFR_SHA256 = "f686e8f3ded377d7bc87d216a90e9e9512df4156e75b06c655a16648ae8765b2"
COREMOD_RAW = (
    "https://raw.githubusercontent.com/GTNewHorizons/NewHorizonsCoreMod/{tag}/"
    "src/main/java/com/dreammaster/scripts/ScriptGalacticraft.java"
)
COREMOD_TAGS = ["2.7.4", "2.8.0", "2.9.0"]
GC_JAR_FOR_MAPPING = {"version": "3.4.37-GTNH",
                      "sha256": "96b7bc04bfdac155889ecddba865b374278d085289dd0d1d1ef1ba881fea8630"}

# Static item field -> (Atlas mod, internalName). Meta comes from the stack
# expression. GS "dreamcraft" fields are GameRegistry.findItem("dreamcraft", X)
# lookups in GSItems.java; GC/Mars/Asteroids fields are the mods' own items.
FIELD_MAP = {
    "GSItems.ModuleLander": ("GalaxySpace", "item.ModuleLander"),
    "GSItems.ModuleLanderT2": ("GalaxySpace", "item.ModuleLander2"),
    "GSItems.ModuleLanderT3": ("GalaxySpace", "item.ModuleLander3"),
    "GSItems.ControlComputer": ("GalaxySpace", "item.RocketControlComputer"),
    "GSItems.ModuleSmallFuelCanister": ("GalaxySpace", "item.ModuleSmallFuelCanister"),
    "GSItems.mediumFuelCanister": ("dreamcraft", "MediumFuelCanister"),
    "GSItems.largeFuelCanister": ("dreamcraft", "LargeFuelCanister"),
    "GSItems.extraLargeFuelCanister": ("dreamcraft", "ExtraLargeFuelCanister"),
    "GSItems.noseConeT3": ("dreamcraft", "HeavyDutyNoseConeTier3"),
    "GSItems.noseConeT4": ("dreamcraft", "HeavyDutyNoseConeTier4"),
    "GSItems.rocketEngineT3": ("dreamcraft", "HeavyDutyRocketEngineTier3"),
    "GSItems.rocketEngineT4": ("dreamcraft", "HeavyDutyRocketEngineTier4"),
    "GSItems.finsT3": ("dreamcraft", "HeavyDutyRocketFinsTier3"),
    "GSItems.finsT4": ("dreamcraft", "HeavyDutyRocketFinsTier4"),
    "GSBlocks.ironChest": ("IronChest", "BlockIronChest"),
    "GCItems.partNoseCone": ("GalacticraftCore", "item.noseCone"),
    "GCItems.heavyPlatingTier1": ("GalacticraftCore", "item.heavyPlating"),
    "GCItems.rocketEngine": ("GalacticraftCore", "item.engine"),
    "GCItems.partFins": ("GalacticraftCore", "item.rocketFins"),
    "GCItems.rocketTier1": ("GalacticraftCore", "item.spaceship"),
    "GCItems.basicItem": ("GalacticraftCore", "item.basicItem"),
    "GCItems.partBuggy": ("GalacticraftCore", "item.buggymat"),
    "GCItems.buggy": ("GalacticraftCore", "item.buggy"),
    "GCItems.meteoricIronIngot": ("GalacticraftCore", "item.meteoricIronIngot"),
    "GCItems.flagPole": ("GalacticraftCore", "item.steelPole"),
    "MarsItems.marsItemBasic": ("GalacticraftMars", "item.null"),
    "MarsItems.spaceship": ("GalacticraftMars", "item.spaceshipTier2"),
    "AsteroidsItems.heavyNoseCone": ("GalacticraftMars", "item.heavyNoseCone"),
    "AsteroidsItems.basicItem": ("GalacticraftMars", "item.itemBasicAsteroids"),
    "AsteroidsItems.tier3Rocket": ("GalacticraftMars", "item.itemTier3Rocket"),
    "AsteroidsItems.orionDrive": ("GalacticraftMars", "item.orionDrive"),
    "AsteroidsItems.astroMiner": ("GalacticraftMars", "item.itemAstroMiner"),
    "AsteroidBlocks.beamReceiver": ("GalacticraftMars", "tile.beamReceiver"),
}
for _t in range(4, 9):
    FIELD_MAP[f"GSItems.heavyDutyPlateT{_t}"] = ("dreamcraft", f"HeavyDutyPlateTier{_t}")
    FIELD_MAP[f"GSItems.Tier{_t}Rocket"] = ("GalaxySpace", f"item.Tier{_t}Rocket")
for _t in (2, 3, 4):
    FIELD_MAP[f"GSItems.boosterT{_t}"] = ("dreamcraft", f"Tier{_t}Booster")


def download(url, dest, sha256=None):
    if dest.exists() and (sha256 is None or hashlib.sha256(dest.read_bytes()).hexdigest() == sha256):
        return dest
    req = urllib.request.Request(url, headers={"User-Agent": "gtnh-atlas-nasa-generator"})
    data = urllib.request.urlopen(req, timeout=300).read()
    if sha256 and hashlib.sha256(data).hexdigest() != sha256:
        raise SystemExit(f"SHA-256 mismatch downloading {url}")
    dest.write_bytes(data)
    return dest


def fetch_text(url):
    req = urllib.request.Request(url, headers={"User-Agent": "gtnh-atlas-nasa-generator"})
    return urllib.request.urlopen(req, timeout=120).read().decode("utf-8")


# ---------- expression handling ----------
# Exprs are normalized to keys:
#   field:<ModItems.field>@<meta>   moditem:<internalName>@<meta>
#   chest@<meta>                    unificator:<prefix>/<material>
#   itemlist:<EntryName>

def itemstack_key(inner):
    """Parse the inside of new ItemStack(...) -> (key, count)."""
    inner = re.sub(r"^\(Item\)\s*", "", inner.strip())
    parts = [p.strip() for p in inner.split(",")]
    field = parts[0]
    if not re.fullmatch(r"[A-Za-z_][\w.]*", field):
        raise ValueError(f"unexpected ItemStack field: {inner!r}")
    count = int(parts[1]) if len(parts) > 1 else 1
    meta = int(parts[2]) if len(parts) > 2 else 0
    if count != 1:
        raise ValueError(f"expected count 1 in ItemStack({inner}), got {count}")
    return f"field:{field}@{meta}"


def expr_key(expr):
    expr = expr.strip()
    if expr == "null":
        return None
    m = re.fullmatch(r"new ItemStack\((.+)\)", expr)
    if m:
        return itemstack_key(m.group(1))
    m = re.fullmatch(r'getModItem\(([\w.]+),\s*"([^"]+)",\s*1(?:,\s*(\d+))?\)', expr)
    if m:
        mod_expr, internal, meta = m.group(1), m.group(2), int(m.group(3) or 0)
        if re.search(r"GALAXYSPACE", mod_expr, re.I):
            mod = "GalaxySpace"
        elif re.search(r"GREGTECH", mod_expr, re.I):
            mod = "gregtech"
        else:
            raise ValueError(f"unrecognized getModItem mod expression: {mod_expr!r}")
        return f"moditem:{mod}:{internal}@{meta}"
    m = re.fullmatch(r"RecipeUtil\.getChestItemStack\(1,\s*(\d+)\)", expr)
    if m:
        return f"chest@{m.group(1)}"
    m = re.fullmatch(r"GTOreDictUnificator\.get\(OrePrefixes\.(\w+),\s*Materials\.(\w+),\s*1\)", expr)
    if m:
        return f"unificator:{m.group(1)}/{m.group(2)}"
    m = re.fullmatch(r"ItemList\.(\w+)\.get\(1\)", expr)
    if m:
        if m.group(1) == "Electric_Motor_EV":
            return "moditem:gregtech:gt.metaitem.01@32603"
        return f"itemlist:{m.group(1)}"
    raise ValueError(f"unrecognized bench item expression: {expr!r}")


LOOP_BLOCK_RE = re.compile(
    r"for\s*\((?:int\s+)?i = (\d+);\s*i <= (\d+);(?:\s*\+\+i|\s*i\+\+)\)\s*\{\s*input\.put\(i,\s*(.+?)\);\s*\}",
    re.DOTALL,
)


def expand_loops(text):
    """Expand `for (i = A; i <= B; ...) { input.put(i, EXPR); }` into per-slot puts."""
    def repl(m):
        lo, hi, expr = int(m.group(1)), int(m.group(2)), m.group(3).strip()
        return "\n".join(f"input.put({s}, {expr});" for s in range(lo, hi + 1))
    return LOOP_BLOCK_RE.sub(repl, text)


def parse_rocket_recipes(text):
    lines = expand_loops(text).splitlines()
    # Restrict to registerRecipes() body.
    start = next(i for i, l in enumerate(lines) if "registerRecipes()" in l)
    recipes, base, variant_slot, variant_expr = [], {}, None, None
    i = start
    while i < len(lines):
        line = lines[i].strip()
        i += 1
        if line.startswith("input = new HashMap"):
            base = {}
            continue
        m = re.search(r"\binput\.put\((\d+),\s*(.+)\);\s*$", line)
        if m:
            base[int(m.group(1))] = expr_key(m.group(2))
            continue
        m = re.search(r"\binput2\.put\((\d+),\s*(.+)\);\s*$", line)
        if m:
            variant_slot = int(m.group(1))
            variant_expr = expr_key(m.group(2))
            continue
        m = re.search(r"addT(\d)RocketRecipe\(.*new ItemStack\((.+)\),\s*input2\)", line)
        if m:
            tier = int(m.group(1))
            out_key = itemstack_key(m.group(2))
            out_meta = int(out_key.rsplit("@", 1)[1])
            slots = dict(base)
            if variant_expr is not None:
                slots[variant_slot] = variant_expr
            recipes.append({
                "slug": f"gs-t{tier}-rocket-m{out_meta}",
                "output": out_key,
                "inputs": [(s, slots[s]) for s in sorted(slots)],
            })
            variant_slot, variant_expr = None, None
    if len(recipes) != 32:
        raise SystemExit(f"expected 32 GalaxySpace recipes, parsed {len(recipes)}")
    base_counts = {1: 18, 2: 24, 3: 28, 4: 31, 5: 33, 6: 38, 7: 41, 8: 52}
    for r in recipes:
        tier = int(r["slug"].split("-")[1][1:])
        meta = int(r["slug"].rsplit("-m", 1)[1])
        expected = base_counts[tier] + (0 if meta == 0 else 1)
        if len(r["inputs"]) != expected:
            raise SystemExit(f"{r['slug']}: expected {expected} inputs, parsed {len(r['inputs'])}")
    return recipes


def parse_nh_scripts(text):
    """Parse buggy/cargo/astro bench registrations from ScriptGalacticraft.java."""
    wanted = {"buggyRecipes": "buggy", "cargoRecipes": "cargo", "astroMinerRecipes": "astro"}
    recipes, ctx = [], None
    base, variant = {}, (None, None)
    for raw in expand_loops(text).splitlines():
        line = raw.strip()
        m = re.search(r"\bvoid (buggyRecipes|cargoRecipes|astroMinerRecipes)\s*\(\)", line)
        if m:
            ctx = wanted[m.group(1)]
            base, variant = {}, (None, None)
            continue
        if re.search(r"\bvoid (buggyNeiRecipes|cargoNeiRecipes|astroNeiRecipes)\s*\(\)", line):
            ctx = None
            continue
        if ctx is None:
            continue
        if line.startswith("HashMap<Integer, ItemStack> input =") or line == "input = new HashMap<>();":
            base = {}
            continue
        m = re.search(r"\binput\.put\((\d+),\s*(.+)\);\s*$", line)
        if m and "input2.put" not in line:
            base[int(m.group(1))] = expr_key(m.group(2))
            continue
        m = re.search(r"\binput2\.put\((\d+),\s*(.+)\);\s*$", line)
        if m:
            variant = (int(m.group(1)), expr_key(m.group(2)))
            continue
        m = re.search(r"addBuggyBenchRecipe\(new ItemStack\((.+)\),\s*input2\)", line)
        if m:
            slot, key = variant
            slots = dict(base)
            if key is not None:
                slots[slot] = key
            out = itemstack_key(m.group(1))
            recipes.append({"slug": f"buggy-m{out.rsplit('@', 1)[1]}", "output": out,
                            "inputs": [(s, slots[s]) for s in sorted(slots)]})
            continue
        m = re.search(r"adCargoRocketRecipe\(new ItemStack\((.+)\),\s*input2\)", line)
        if m:
            slot, key = variant
            slots = dict(base)
            if key is not None:
                slots[slot] = key
            out = itemstack_key(m.group(1))
            recipes.append({"slug": f"cargo-m{out.rsplit('@', 1)[1]}", "output": out,
                            "inputs": [(s, slots[s]) for s in sorted(slots)]})
            continue
        m = re.search(r"addAstroMinerRecipe\(new NasaWorkbenchRecipe\(new ItemStack\((.+)\),\s*input\)\)", line)
        if m:
            out = itemstack_key(m.group(1))
            recipes.append({"slug": "astro-miner", "output": out,
                            "inputs": [(s, base[s]) for s in sorted(base)]})
    if len(recipes) != 8:
        raise SystemExit(f"expected 8 NHCoreMod bench recipes, parsed {len(recipes)}")
    expected_counts = {"buggy-m0": 34, "buggy-m1": 35, "buggy-m2": 35, "buggy-m3": 35,
                       "cargo-m11": 20, "cargo-m12": 20, "cargo-m13": 20, "astro-miner": 29}
    for r in recipes:
        if len(r["inputs"]) != expected_counts[r["slug"]]:
            raise SystemExit(f"{r['slug']}: expected {expected_counts[r['slug']]} inputs, parsed {len(r['inputs'])}")
    return recipes


# ---------- Atlas binary goods (port of dist/repository.js goods layout) ----------

class GoodsRepo:
    def __init__(self, data_bin):
        import gzip
        raw = gzip.decompress(Path(data_bin).read_bytes())
        self.bytes = raw
        self.el = array.array("i")
        self.el.frombytes(raw[: len(raw) - (len(raw) % 4)])
        if sys.byteorder != "little":
            self.el.byteswap()
        self.version = self.el[0]
        self.items = [self._good(p) for p in self._slice(self.el[1])]

    def _slice(self, ptr):
        n = self.el[ptr]
        return list(self.el[ptr + 1: ptr + 1 + n])

    def _string(self, ptr):
        if ptr == -1:
            return None
        n = self.el[ptr]
        begin = ptr * 4 + 4
        return self.bytes[begin: begin + n].decode("utf-8", errors="replace")

    def _good(self, p):
        return {
            "id": self._string(self.el[p + 4]),
            "name": self._string(self.el[p + 5]),
            "mod": self._string(self.el[p + 6]),
            "internalName": self._string(self.el[p + 7]),
            "damage": self.el[p + 16],
        }


NAME_RESOLUTIONS = {
    "unificator:stick/StainlessSteel": ("gregtech", "Stainless Steel Rod"),
    "unificator:screw/StainlessSteel": ("gregtech", "Stainless Steel Screw"),
    "itemlist:Electric_Motor_EV": ("gregtech", "Electric Motor (EV)"),
}


def _norm_internal(value):
    # dreamcraft dropped the "item." registry prefix between 2.8.0 and 2.9.0
    # (e.g. item.MediumFuelCanister -> MediumFuelCanister); normalize both sides.
    return value[5:] if value and value.startswith("item.") else value


def resolve(key, goods):
    if key.startswith("field:"):
        field, meta = key[6:].rsplit("@", 1)
        mod, internal = FIELD_MAP[field]
        hits = [g for g in goods if g["mod"] == mod and _norm_internal(g["internalName"]) == _norm_internal(internal) and g["damage"] == int(meta)]
    elif key.startswith("moditem:"):
        mod, rest = key[8:].split(":", 1)
        internal, meta = rest.rsplit("@", 1)
        hits = [g for g in goods if g["mod"] == mod and _norm_internal(g["internalName"]) == _norm_internal(internal) and g["damage"] == int(meta)]
    elif key.startswith("chest@"):
        meta = int(key.split("@", 1)[1])
        hits = [g for g in goods if g["mod"] == "IronChest" and g["internalName"] == "BlockIronChest" and g["damage"] == meta]
    elif key in NAME_RESOLUTIONS:
        mod, name = NAME_RESOLUTIONS[key]
        hits = [g for g in goods if g["mod"] == mod and g["name"] == name]
    else:
        raise SystemExit(f"no resolver for expression key {key}")
    if len(hits) != 1:
        raise SystemExit(f"resolving {key} gave {len(hits)} goods (expected exactly 1)")
    return hits[0]["id"]


def build_dataset(dataset, raw_recipes, work):
    repo = GoodsRepo(ROOT / dataset["dataUrl"])
    entries = []
    for r in raw_recipes:
        entries.append({
            "id": f"r:gtnh-atlas-supp:nasa-workbench:{r['slug']}",
            "machine": "NASA Workbench",
            "shapeless": False,
            "dimensions": None,
            "gtRecipe": None,
            "inputs": [{"good": resolve(k, repo.items), "amount": 1, "slot": s} for s, k in r["inputs"]],
            "outputs": [{"good": resolve(r["output"], repo.items), "amount": 1, "slot": 0}],
        })
    return {
        "schemaVersion": 1,
        "datasetId": dataset["id"],
        "source": {
            "galaxySpaceJar": {"version": GS_VERSION, "sha256": GS_JAR_SHA256,
                               "rocketRecipesClassSha256": ROCKET_RECIPES_CLASS_SHA256,
                               "verifiedIdenticalAcross": ["1.1.107-GTNH-pre", "1.1.113-GTNH", "1.1.121-GTNH", "1.1.137-GTNH", "1.1.144-GTNH", "1.1.148-GTNH"]},
            "newHorizonsCoreMod": {"file": "src/main/java/com/dreammaster/scripts/ScriptGalacticraft.java",
                                   "tagsCompared": COREMOD_TAGS, "benchCoreIdenticalAcrossTags": True},
            "galacticraftJarForFieldMapping": GC_JAR_FOR_MAPPING,
            "note": "Bench recipes are hard-coded Java registrations (GalaxySpace RocketRecipes + NHCoreMod ScriptGalacticraft); no .zs/config source exists. Cross-check against an in-game NEI dump before treating counts as final.",
        },
        "recipes": entries,
    }


def get_rocket_recipes_source(work):
    jar = download(GS_JAR_URL, work / f"Galaxy-Space-GTNH-{GS_VERSION}-dev.jar", GS_JAR_SHA256)
    with zipfile.ZipFile(jar) as z:
        cls = z.read("galaxyspace/core/recipe/RocketRecipes.class")
    if hashlib.sha256(cls).hexdigest() != ROCKET_RECIPES_CLASS_SHA256:
        raise SystemExit("RocketRecipes.class SHA-256 mismatch (upstream changed the class; re-verify before regenerating)")
    class_path = work / "galaxyspace/core/recipe/RocketRecipes.class"
    class_path.parent.mkdir(parents=True, exist_ok=True)
    class_path.write_bytes(cls)
    cfr = download(CFR_URL, work / "cfr-0.152.jar", CFR_SHA256)
    outdir = work / "cfr-out"
    subprocess.run(["java", "-jar", str(cfr), str(class_path), "--outputdir", str(outdir)], check=True, capture_output=True)
    java_file = outdir / "galaxyspace/core/recipe/RocketRecipes.java"
    return java_file.read_text()


def main():
    check_only = "--check" in sys.argv
    manifest = json.loads((ROOT / "data/manifest.json").read_text())
    available = [d for d in manifest["datasets"] if d.get("available")]
    with tempfile.TemporaryDirectory(prefix="nasa-supplemental-") as td:
        work = Path(td)
        gs_recipes = parse_rocket_recipes(get_rocket_recipes_source(work))
        era_recipes = {}
        for tag in COREMOD_TAGS:
            era_recipes[tag] = parse_nh_scripts(fetch_text(COREMOD_RAW.format(tag=tag)))
        first_era = era_recipes[COREMOD_TAGS[0]]
        if any(v != first_era for v in era_recipes.values()):
            raise SystemExit("NHCoreMod bench registrations differ between pack tags; refusing to guess which era wins")
        raw_recipes = gs_recipes + era_recipes[COREMOD_TAGS[1]]
        outputs = {}
        for dataset in available:
            payload = build_dataset(dataset, raw_recipes, work)
            text = json.dumps(payload, indent=2) + "\n"
            dest = ROOT / "data/supplemental" / f"{dataset['id']}.json"
            outputs[dataset["id"]] = (dest, text, len(payload["recipes"]))
        for ds_id, (dest, text, count) in outputs.items():
            if check_only:
                current = dest.read_text() if dest.exists() else ""
                status = "MATCH" if current == text else "STALE"
                print(f"{status} {ds_id}: {count} recipes, sha256={hashlib.sha256(text.encode()).hexdigest()}")
                if current != text:
                    raise SystemExit(f"{dest} is stale; run without --check to regenerate")
            else:
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_text(text)
                print(f"wrote {dest.relative_to(ROOT)}: {count} recipes, sha256={hashlib.sha256(text.encode()).hexdigest()}")


if __name__ == "__main__":
    main()
