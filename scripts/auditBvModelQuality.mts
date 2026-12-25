import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
// TypeScript 7 has no compiler API; the pinned 6 keeps createSourceFile (as scripts/architecture/layers.ts).
import ts from "@typescript/typescript6";
import { SHIP_VARIANTS } from "../src/buildings/ships/shipVariants";

const root = process.cwd();
const codex = "Codex GPT-6.1 Sol";
type Row = { category: string; id: string; name: string; source: string; highAuthors: string[]; evidence: string };
const rows: Row[] = [];
const add = (row: Row) => rows.push(row);
const load = async (file: string) => import(pathToFileURL(path.join(root, file)).href);

for (const name of (await readdir("src/buildings/medieval")).filter(name => name.endsWith("Models.ts")).sort()) {
  const source = `src/buildings/medieval/${name}`;
  for (const model of (await load(source)).models) {
    if (model.task === 43) continue;
    const highs = model.variants?.filter((v: { level: string }) => ["high", "ultra"].includes(v.level));
    const highAuthors: string[] = highs?.map((v: { author: string }) => v.author) ?? [];
    if (model.quality === "high") highAuthors.push(model.author ?? codex);
    add({ category: `Medieval ${String(model.task).padStart(2, "0")}`, id: model.id, name: model.name, source,
      highAuthors: [...new Set(highAuthors)], evidence: highs?.length ? "variants: high/ultra" : model.quality === "high" ? "quality: high; detailed factory" : "single/default; assumed Low" });
  }
}
for (const name of (await readdir("src/buildings/landmarks")).filter(name => name.endsWith(".ts") && !name.endsWith(".test.ts")).sort()) {
  const source = `src/buildings/landmarks/${name}`;
  if (["architectureKit.ts", "landmarkTestSupport.ts"].includes(name)) continue;
  const model = (await load(source)).model;
  if (!model) throw new Error(`Missing landmark export: ${source}`);
  const highAuthors: string[] = [model.highDetail, model.ultraDetail].filter(Boolean).map(v => v.author ?? model.author ?? codex);
  add({ category: `${model.style} landmark`, id: model.id, name: model.name, source, highAuthors: [...new Set(highAuthors)],
    evidence: highAuthors.length ? "highDetail/ultraDetail" : "base only; documented low-resolution" });
}
for (const name of (await readdir("src/buildings/catalogue")).filter(name => name.endsWith(".json")).sort()) {
  const source = `src/buildings/catalogue/${name}`;
  const record = JSON.parse(await readFile(source, "utf8"));
  add({ category: "Catalogue", id: record.id, name: record.name, source, highAuthors: [], evidence: "catalogueMassing; Low" });
}

// Discover the named model definitions actually imported by BV, rather than CE-only models. The studies
// (src/model-viewer/studies) import them, each by a relative path or by the "@/" alias.
const studiesRoot = "src/model-viewer/studies";
const symbolsBySource = new Map<string, Set<string>>();
for (const name of (await readdir(studiesRoot, { recursive: true })).sort()) {
  if (!name.endsWith(".ts") || name.endsWith(".test.ts")) continue;
  const file = path.join(studiesRoot, name);
  const study = ts.createSourceFile(file, await readFile(file, "utf8"), ts.ScriptTarget.Latest, true);
  for (const statement of study.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const specifier = statement.moduleSpecifier.text;
    const source = `${specifier.startsWith("@/") ? path.join("src", specifier.slice(2)) : path.join(path.dirname(file), specifier)}.ts`;
    if (!source.startsWith("src/buildings/")) continue;
    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) continue;
    const symbols = clause.namedBindings.elements.filter(el => !el.isTypeOnly).map(el => (el.propertyName ?? el.name).text);
    if (!symbols.length) continue;
    const known = symbolsBySource.get(source) ?? new Set<string>();
    for (const symbol of symbols) known.add(symbol);
    symbolsBySource.set(source, known);
  }
}
// A moved folder must not pass as an audit without these models.
if (!symbolsBySource.size) throw new Error(`No model imports found in ${studiesRoot}`);
const seen = new Set<string>();
for (const [source, symbols] of [...symbolsBySource].sort(([a], [b]) => (a < b ? -1 : 1))) {
  const module = await load(source);
  for (const symbol of symbols) {
    if (!/^[A-Z][A-Z_]+$/.test(symbol)) continue;
    const value = module[symbol];
    if (!value || typeof value !== "object") continue;
    if (symbol === "REGIONAL_HOUSES") {
      for (const profile of ["mediterranean", "atlantic", "northern-wooded", "northern-urban", "stone-upland"])
        add({ category: "Regional house", id: `regional-${profile}`, name: profile, source, highAuthors: [value.author], evidence: "explicit high/low factory; Opus only" });
      continue;
    }
    const houseName = symbol === "EARTHEN_HOUSES" ? "Earthen flat-roof houses" : symbol === "POLYGON_HOUSES" ? "Polygonal and narrow houses" : undefined;
    const definitions: [string, { id?: string; name?: string; author?: string }][] = "name" in value || houseName ? [[symbol, value]] : Array.isArray(value) ? value.map((v, i) => [String(i), v]) : Object.entries(value);
    for (const [entryKey, definition] of definitions) {
      if (!definition || typeof definition !== "object") continue;
      const label = definition.name ?? houseName ?? (symbol === "HANGING_SIGN_TEMPLATES" ? definition.id : undefined);
      if (!label) continue;
      const id = definition.id ?? `${symbol.toLowerCase().replaceAll("_", "-")}${entryKey === symbol ? "" : `-${entryKey}`}`;
      const key = `${source}:${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const isBasilica = symbol === "BASILICA_TEMPLE";
      const isHouse = ["EARTHEN_HOUSES", "POLYGON_HOUSES"].includes(symbol);
      const isOpusGalleon = symbol === "OPUS_GALLEON";
      const highAuthors = ["SLOOP", "CARAVEL", "CARRACK", "GALLEON"].includes(symbol)
        ? SHIP_VARIANTS.filter(v => v.family === `ship.${symbol.toLowerCase()}` && v.level === "high").map(v => v.author)
        : isBasilica || isHouse || isOpusGalleon ? [definition.author ?? codex] : [];
      const states = symbol === "MEDIEVAL_CONTAINERS" ? ["empty", "closed", "loaded"] : [""];
      for (const state of states)
        add({ category: "Direct BV study", id: state ? `${id}-${state}` : id, name: `${label}${state ? ` · ${state}` : ""}`, source,
          highAuthors, evidence: highAuthors.length ? "explicit high/low factory" : "single/default; assumed Low" });
    }
  }
}
const missing = rows.filter(row => !row.highAuthors.includes(codex));
const completed = rows.filter(row => row.highAuthors.includes(codex));
const table = (list: Row[]) => [
  "| Category | ID | Model | Quality evidence |", "| --- | --- | --- | --- |",
  ...list.map(row => `| ${row.category} | \`${row.id}\` | ${row.name.replaceAll("|", "/")} | ${row.evidence}${row.highAuthors.length ? `; ${row.highAuthors.join(", ")}` : ""} - [source](../../${row.source}) |`)
].join("\n");
const summary = [...new Set(rows.map(row => row.category))].sort().map(category => {
  const all = rows.filter(row => row.category === category);
  return `| ${category} | ${all.length} | ${all.filter(row => row.highAuthors.includes(codex)).length} | ${all.filter(row => !row.highAuthors.includes(codex)).length} |`;
});
const report = `# BV non-tree Codex high-quality model audit (2026-10-31)

Regenerate: \`node --import tsx scripts/auditBvModelQuality.mts\`

## Shared-component production rules

Read [BV composite models and per-part quality](../plan/bv-composite-models.md) before starting each candidate. Reuse its explicit factories, connection contracts, part ledger and BV isolation workflow. Do not independently rebuild elements that should be shared.

- Cloth and craft guild halls use one shared architecture profile: upper floor 3.32 m, upper wall 3.25 m, roof rise 2.2 m, east-side exterior stair, door Z=-2.3 m, and masonry arcade supports. Trade decoration must not change these dimensions or connections.
- Before Medieval 35 crane High work, follow [CE crane siting, cargo berths and lighter transfer](../plan/ce-harbor-cranes-and-cargo-berths.md). Resolve vessel cargo access, quay support, crane reach/height and the unloading route together; do not extend a jib to compensate for a failed berth.
- Check existing components before adding stairs, floor supports, roofs or balconies. Regenerate from profile parameters; do not resize a completed assembly.
- For future attachments, retain continuous host walls/roofs and use controlled overlap. Do not cut a bespoke socket for one chapel or workshop footprint: smaller replacements must not leave gaps. Functional doors/windows are separate. This is forward guidance, not a request to revise Notre-Dame.
- Different stair sides, floor heights or support systems require a named, documented preset. The town bell turret and timber-post market hall are civic presets, not arbitrary craft-guild differences.
- Verify unintended collisions, physical support/contact, doorway clearance, functional roof penetrations, ownership and standalone part display. Preserve intended attachment overlap on continuous hosts. Count shared placement variants as audit records, not newly independent High assets. Legacy Low/default factories retain their compatibility identities.

## Rules

- Do not commit completed-model screenshots or link their PNG files in these records. Inspect models and parts in BV; temporary images may be used for local verification only.

- Authorship does not establish quality. Single/default/unspecified models are treated as Low.
- High evidence: highDetail/ultraDetail, registered high/ultra factories, or explicit high preview metadata backed by a high/low factory.
- Triangle counts, names and hardcoded BV labels do not establish quality. Opus-only High remains a missing Codex edition. Codex Ultra qualifies as an existing detailed edition.
- Records correspond to BV entries and author editions, including size/state previews and duplicate presentations of shared factories. These totals are not counts of unique assets. Catalogue massing and separate exterior studies are listed separately.
- Excludes trees (Medieval 43) and the crag/escarpment terrain diagnostics. Interactive sign combinations, wall cultures and castle phases are not counted as additional assets.

## Summary

Records: **${rows.length}**. Codex High or Ultra available: **${completed.length}**. Missing candidates: **${missing.length}**.

| Category | Records | Codex High available | Missing candidates |
| --- | ---: | ---: | ---: |
${summary.join("\n")}

## Completed batches and next work

1. Fixed the unspecified-quality fallback and the hardcoded town-wall High labels to Low. Preserved explicit high/low factories for facilities, bridges and the Opus galleon.
2. Added new Codex High factories for farm-barn, threshing-barn and hay-shelter. BV offers Low/High; the old create factory remains unchanged as Low. No existing CE adoption was switched.
3. Second batch (2026-11-01): added High for the three Medieval 02 boundaries and four Medieval 04 animal houses. See [verification and previews](bv-boundary-animal-high-20261101.md).
4. Third batch (2026-11-01): added High for the two Medieval 05 troughs and two Medieval 06 market stalls. See [verification and previews](bv-trough-market-high-20261101.md).
5. Fourth batch (2026-11-01): added High for the three Medieval 07 dwellings and two Medieval 08 shop houses. The existing default dwelling variants remain registered for CE. See [verification and previews](bv-dwelling-shop-high-20261101.md).
6. Fifth batch (2026-11-01): added High for the three Medieval 09 hand carts and three Medieval 10 bakeries. See [verification and previews](bv-cart-bakery-high-20261101.md).
7. Sixth batch (2026-11-01): added High for the two Medieval 11 smithies and two Medieval 12 inns. Existing default smithy variants remain registered for CE. See [verification and previews](bv-smithy-inn-high-20261101.md).
8. Seventh batch (2026-11-01): added High for the three Medieval 13 fuel stores and two Medieval 14 churches, preserving their default CE variants. See [verification and previews](bv-fuel-church-high-20261101.md).
9. Eighth batch (2026-11-01): added High for the two Medieval 15 breweries and two Medieval 16 granaries, preserving the default granary variants used by CE. See [verification and previews](bv-brewery-granary-high-20261101.md).
10. Ninth batch (2026-11-01): added High for the two Medieval 17 warehouses and the Medieval 18 livestock market, preserving their default CE variants. See [verification and previews](bv-warehouse-market-high-20261101.md).
11. Composite-model phase (2026-11-01): audited the friary's Ultra vegetation and detailed well, introduced independent components and quality budgets, and decomposed shop houses, bakeries, inns and breweries. Added a new High urban friary with actual masonry apertures, buttresses, roof intersections, a pointed cloister arcade and detailed bellcote. CE keeps its default Low architecture. See [verification and previews](bv-friary-high-p4-20261101.md).
12. Tenth model batch (2026-11-01): added High for the three Medieval 19 grave markers and three Medieval 20 textile/leather workshops, preserving default CE grave-marker variants. See [verification and previews](bv-grave-textile-high-20261101.md).
13. Eleventh model batch (2026-11-01): added High for the two Medieval 21 woodworking workshops and the Medieval 22 tannery, preserving the default CE tannery variant. See [verification and previews](bv-woodworking-tannery-high-20261101.md).
14. Twelfth model batch (2026-11-01): added High for the two Medieval 23 small boats and the Medieval 25 public granary, preserving the default CE public-granary variant. See [verification and previews](bv-boat-public-granary-high-20261101.md).
15. Thirteenth model batch (2026-11-01): added High for the two Medieval 26 civic halls and the Medieval 27 cloth merchants hall, preserving the default CE cloth-hall variant. See [verification and previews](bv-civic-cloth-hall-high-20261101.md).
16. Fourteenth model batch (2026-11-01): added High for the four Medieval 28 craft guild halls and the Medieval 29 stone yard. Guild halls share the cloth hall architecture profile, masonry supports and east stair; trade dressing is a separate part. Preserved default CE variants. See [verification and previews](bv-guild-stone-yard-high-20261101.md).
17. Fifteenth model batch (2026-11-01): added High for the Medieval 30 lime kiln and Medieval 31 bleaching field, each with three independently inspectable components. Preserved default CE variants. See [verification, sources and previews](bv-kiln-bleaching-high-20261101.md).
18. Sixteenth model batch (2026-11-01): added High for the remaining Medieval 32 domestic ranges and the Medieval 34 pottery workshop. Reused monastery buildings/cloister, workshop shelter/benches and shared masonry kiln passages. Added independent component views and preserved original Low factories. See [verification, sources and previews](bv-domestic-pottery-high-20261101.md).
19. Harbor prerequisite (2026-11-01): investigated historical crane sites and cargo transfer, and audited independent ship/crane placement plus the 2D/3D arm-length mismatch. Implemented the initial cargo-quay/lighter contract for flat sea ports, fixed-radius reach/depth/rigging/approach checks and shared 2D/3D crane dimensions; validated three waiting ships and a broadside lighter in CE. Added Medieval 35 High for treadwheel and hand-winch cranes with four components, shared BV/CE construction dimensions, quality-sensitive CE adoption and prototype disposal. See [verification and previews](bv-harbor-cranes-high-20261101.md) and [CE harbor crane planning](../plan/ce-harbor-cranes-and-cargo-berths.md); river/relief sites and furled sailing rigs remain follow-up work. Next is Medieval 36 town gallows. Continue component inspection of named landmarks; regional houses, standalone props and the Codex basilica remain later batches.
20. Regenerate this report after each batch. Verify geometry, dimensions, projections, ownership and BV selection. Relabelling or subdividing an existing basic model does not complete High.

## First-batch verification (2026-11-01 JST)

- Related Vitest tests: modelComparison (5), adoption (3), barnDetails (5), all passed. The new doorway ray test initially detected a central post obstruction; the post was removed and the five barn tests passed on rerun.
- TypeScript: \`npx tsc --noEmit\` passed. Biome checks passed for changed source files; \`git diff --check\` passed.
- Live BV: all three models switched between Low and High with Codex authorship and separate complexity columns. Basic timber fence and town wall displayed Low; explicit citadel/bridge previews retained High.
- Browser console: no model/application errors; an unrelated favicon.ico 404 was observed.

| Model | Low triangles | High triangles | High meshes |
| --- | ---: | ---: | ---: |
| Timber farm barn | 2,310 | 11,780 | 5 |
| Threshing barn | 1,134 | 13,688 | 7 |
| Open hay shelter | 1,228 | 8,592 | 5 |

## Missing Codex High candidates

${table(missing)}

## Codex High available

${table(completed)}
`;
await writeFile("docs/analytics/bv-non-tree-high-quality-audit-20261031.md", report);
console.log(JSON.stringify({ records: rows.length, codexHigh: completed.length, missing: missing.length }));
