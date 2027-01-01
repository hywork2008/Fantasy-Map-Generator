import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorUrbanAlgorithm, VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { usesCompoundEngine } from "./settlementGroup";

/** Output-changing revisions bump this; recipe links refuse documents adopted by another version. */
// v21–v23: the Opus shop-house workhomes (docs/plan/bv-workhome-facade-variation.md W3, W4) on each plot fabric.
// v24–v26: guild halls by the town's culture and size (same plan, W5a).
// v27–v29: German-style guild houses as town houses in the street row (W5b).
// v30–v32: an English-style town's guildhall in its market place (W5c).
// v33–v34: burgage town trades as a shop-house and its rear works (docs/plan/ce-town-trade-rear-works.md R2).
// v35–v36: fishmongers and butchers so too, in the rows facing the market place (same plan, R3).
// v37–v38: a rear works stands only in the backland, clear of the streets beside or behind its plot; a street block
// bent by a gate road is inset edge by edge, not cut into long triangles.
// v39–v40: a cut from a block's notch leaves its wedge open; no front house is a wedge's corner.
// v41–v43: the Opus ropewalk (docs/plan/opus-ropewalk.md): same plot and door, its own height.
// v44–v45: each butcher his own shop in the Butcher Row of a burgage town (ce-town-trade-rear-works.md §10.8).
// v46–v48: ropewalks beside the roads out of the gates (docs/plan/ce-outskirts-workshop-sizes.md S1).
// v47–v49: the Opus smithy after Newington on a 10 x 8 m envelope (same plan, S2); the ropewalks behind the row
// facing the road, a lane to their door (§8.2).
// v48–v50: coopers at the inland rate of York, more in ports (same plan, S3).
// v49–v51: ropewalks as long as the ground allows (54 to 180 m, a port's to 300 m), along the wall when no road
// has room, else left unplaced (same plan, §8.9).
// v50–v52: a coastal town's ropewalks too, its wall closed along the shore for them (same plan, §8.11).
// v51–v53: coopers and horse mills in town; smiths and chandlers spread among the roadside houses; lime and tile
// yards and potters apart past the houses, the rest beyond the map (same plan, §8.15); a facility's parcel keeps
// off the streets with its lots' leftovers too.
// v52–v54: earth potters at about one works in a town of 5,000 (same plan, §8.16).
// v53–v55: a straight coast's town stands further inland and its `through` river runs straight; the tanners' row
// ends at the river's mouth and goes above the town where too little bank lies below (same plan, §8.17); a coastal
// town's wall, closed along the shore, bounds its core and grows its roadside beyond the gates (§8.18, §8.19).
// v54–v56: every street block is laid out, a main road at its edge or not: lanes join it to its neighbours (§8.20).
// v55–v57: a river's placement and form apart; `through` a gentle meander on every site, `beside` clear of the town
// (§8.21).
// v56–v58: a bastioned wall left to the generator takes more bastions as the town grows, each front within 350 m
// (§8.24).
// v57–v59: no main roads to points on a ring (`branches` 0); a port lays one street to its bank, and a large block
// offers a guild hall more than its middle (§8.25).
// v58–v60: a bastioned town's roads enter through its curtains where a turn allows; no two gates overlap; a wall a
// river grazes may be drawn a little smaller (§8.26).
// v59–v62: touching quays are one quayside with one cart path, and the streets' blocks front quays and paths; a strip
// one row deep backs onto its wall, bank or precinct with no lane; a slit through a hole is one street; a cut from a
// notch leaves no sliver beside a street (§8.32); a port's wall open to the shore bounds its burgage plots (§8.33).
// v60–v63: one lane between the church and the plaza and churchyard, laid with the centre; a street along a facility
// is never a strip's back (§8.34).
// v64–v65 (burgage and dense burgage only): a house on a plot opens through its own plot, the front house onto its
// street, a house behind it onto the court towards the front (ce-burgage-plot-fabric.md §8.8).
// v70–v76 (every fabric but the roadside village): a town is generated whole on its generation range (an FMG city's on
// the window FMG exported) and cut to its map (docs/plan/ce-meshless-widened-frame.md §10); a facility or feature the
// map's edge cuts is left out, a facility as unplaced.
export const VECTOR_URBAN_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v70";
/** Burgage plots (docs/plan/ce-burgage-plot-fabric.md) are their own revision. */
export const VECTOR_URBAN_BURGAGE_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v71";
/** Dense burgage plots (plan §8.7). */
export const VECTOR_URBAN_DENSE_BURGAGE_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v72";
/** Roadside village of tofts (docs/plan/ce-meshless-roadside-burgage-village.md). */
export const VECTOR_URBAN_VILLAGE_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v66";
/** Compact lots in medium-sized blocks (`compactBlockScale`). */
export const VECTOR_URBAN_COMPACT_MEDIUM_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v73";
/** Experimental improved compact lots (docs/plan/ce-meshless-compact-block-improvements.md). */
export const VECTOR_URBAN_COMPACT_V2_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v74";
/** Experimental improved medium-block compact lots (`compactBlockScale`). */
export const VECTOR_URBAN_COMPACT_MEDIUM_V2_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v75";
/** Experimental gapless line-subdivided street blocks (2D prototype). */
export const VECTOR_URBAN_SUBDIVIDED_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v76";
/** The compound engine's own revision (docs/plan/ce-meshless-burg-group-generation.md §4.0): a fort, monastery,
 * caravanserai or trading post, apart from the towns' revisions. */
export const VECTOR_URBAN_COMPOUND_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-compound-v1";

/** A Japanese town of strip plots on a grid (docs/plan/ce-meshless-japanese-plot-patterns.md §5.4). */
export const VECTOR_URBAN_JP_STRIP_TOWN_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v77";
/** A Japanese village of ditched homesteads along its roads (docs/plan/ce-meshless-japanese-plot-patterns.md §5.1). */
export const VECTOR_URBAN_JP_CLUSTERED_VILLAGE_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v78";
/** A Japanese village within a moat (docs/plan/ce-meshless-japanese-plot-patterns.md §5.2). */
export const VECTOR_URBAN_JP_MOATED_VILLAGE_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v79";
/** A Japanese castle town (docs/plan/ce-meshless-japanese-plot-patterns.md §5.3). */
export const VECTOR_URBAN_JP_CASTLE_TOWN_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v80";

/** A Japanese post town of strips along one road (docs/plan/ce-meshless-japanese-plot-patterns.md §5.5). */
export const VECTOR_URBAN_JP_ROAD_TOWN_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v81";
/** A Japanese temple town (docs/plan/ce-meshless-japanese-plot-patterns.md §5.6). */
export const VECTOR_URBAN_JP_TEMPLE_TOWN_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v82";
/** A Japanese town of square blocks within a bank and moat (docs/plan/ce-meshless-japanese-plot-patterns.md §5.7). */
export const VECTOR_URBAN_JP_ENCLOSED_TOWN_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v83";
/** A Japanese capital of walled mansions on a chequerboard (docs/plan/ce-meshless-japanese-capital-town.md). */
export const VECTOR_URBAN_JP_CAPITAL_TOWN_ALGORITHM: VectorUrbanAlgorithm = "vector-urban-v84";

/** Each plot pattern's own revision. */
const FABRIC_ALGORITHM: Readonly<Record<PlotFabric, VectorUrbanAlgorithm>> = {
  compact: VECTOR_URBAN_ALGORITHM,
  "compact-medium": VECTOR_URBAN_COMPACT_MEDIUM_ALGORITHM,
  "compact-v2": VECTOR_URBAN_COMPACT_V2_ALGORITHM,
  "compact-medium-v2": VECTOR_URBAN_COMPACT_MEDIUM_V2_ALGORITHM,
  subdivided: VECTOR_URBAN_SUBDIVIDED_ALGORITHM,
  burgage: VECTOR_URBAN_BURGAGE_ALGORITHM,
  "burgage-dense": VECTOR_URBAN_DENSE_BURGAGE_ALGORITHM,
  "burgage-village": VECTOR_URBAN_VILLAGE_ALGORITHM,
  "jp-clustered-village": VECTOR_URBAN_JP_CLUSTERED_VILLAGE_ALGORITHM,
  "jp-moated-village": VECTOR_URBAN_JP_MOATED_VILLAGE_ALGORITHM,
  "jp-castle-town": VECTOR_URBAN_JP_CASTLE_TOWN_ALGORITHM,
  "jp-strip-town": VECTOR_URBAN_JP_STRIP_TOWN_ALGORITHM,
  "jp-road-town": VECTOR_URBAN_JP_ROAD_TOWN_ALGORITHM,
  "jp-temple-town": VECTOR_URBAN_JP_TEMPLE_TOWN_ALGORITHM,
  "jp-enclosed-town": VECTOR_URBAN_JP_ENCLOSED_TOWN_ALGORITHM,
  "jp-capital-town": VECTOR_URBAN_JP_CAPITAL_TOWN_ALGORITHM
};

/** The algorithm that generates with these settings: a compound's for a fort, monastery, caravanserai or trading
 * post (`usesCompoundEngine`), else its plot pattern's. */
export function vectorUrbanAlgorithm(
  settings: Pick<VectorUrbanSettings, "plotFabric" | "settlementGroup"> | undefined
): VectorUrbanAlgorithm {
  if (usesCompoundEngine(settings?.settlementGroup)) return VECTOR_URBAN_COMPOUND_ALGORITHM;
  return FABRIC_ALGORITHM[settings?.plotFabric ?? "compact"];
}

/** The requested settings without the housing culture, which changes how houses look, not what was generated: it
 * is applied to the open city without regenerating it. */
function generatedContext(context: VectorCityDocument["context"]): VectorCityDocument["context"] {
  const requested = context.requestedSettings as { buildingAppearanceProfile?: unknown } | undefined;
  if (!requested || !("buildingAppearanceProfile" in requested)) return context;
  const { buildingAppearanceProfile: _look, ...rest } = requested;
  return { ...context, requestedSettings: rest as NonNullable<VectorCityDocument["context"]["requestedSettings"]> };
}

/** Ownership evidence excludes the evidence itself, display-only stage selection and the housing culture.
 * `legacy` keeps the culture, as documents adopted before it became display-only were fingerprinted. */
function urbanState(doc: VectorCityDocument, legacy = false): string {
  return JSON.stringify({
    paths: doc.paths,
    connections: doc.connections,
    placements: doc.placements,
    regions: doc.regions,
    context: legacy ? doc.context : generatedContext(doc.context),
    site: doc.site,
    recipe: doc.recipe,
    ...(doc.environment
      ? {
          environment: {
            features: doc.environment.features,
            landscape: doc.environment.landscape,
            harbor: doc.environment.harbor,
            defenses: doc.environment.defenses,
            terrain: doc.environment.terrain,
            relief: doc.environment.relief
          }
        }
      : {}),
    // Fabric records carry content hashes; the fingerprint never re-serialises their packed geometry.
    ...(doc.fabric
      ? {
          fabric: [
            doc.fabric.algorithm,
            Object.values(doc.fabric.districts).map(d => d.hash),
            Object.values(doc.fabric.cells).map(c => c.hash)
          ]
        }
      : {})
  });
}

/** Compact ownership evidence; legacy files stored the complete JSON a second time. */
export function vectorUrbanFingerprint(doc: VectorCityDocument, legacy = false): string {
  const value = urbanState(doc, legacy);
  let a = 0x811c9dc5,
    b = 0x9e3779b9;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
  }
  return `urban-v2:${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}`;
}
export function matchesVectorUrbanFingerprint(doc: VectorCityDocument, fingerprint: string) {
  return fingerprint.startsWith("{")
    ? fingerprint === urbanState(doc) || fingerprint === urbanState(doc, true)
    : fingerprint === vectorUrbanFingerprint(doc) || fingerprint === vectorUrbanFingerprint(doc, true);
}
